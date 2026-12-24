# Anis: brief API, server Clerk, Voice and Scribe

The agent lives in `apps/backend/agents/anis/` (layout in `agents/implementation.md`); this
module is its HTTP API.

AI agents guideline MVP1 §6.1, §7.1, §8.3. Anis's reliable part is rules, not the model.

## Brief (this module)

| Endpoint | Who | Does |
|---|---|---|
| `PUT /anis/brief` | Host | Saves goal, planned minutes and agenda points (at most 12, in order). Points are matched by `room_agenda_item_key`, so their Clerk state survives edits; points left out are soft-deleted. Refused once the room is closed. Audited with counts only. |
| `GET /anis/brief?room_uid=` | Room members | The brief and each point's state as the Clerk last saw it, or `data: null`. |

Vault tables (migration `20261207120000_add_anis_brief`, applied to older vaults on first use):
`room_brief`, `room_agenda_item`, `anis_alert`.

The frontend saves the host's brief here (`useAnis`, `isHost`) and everyone else's private agenda
below. The browser analysis remains the instant preview.

## Private agendas (team decision of 17 Dec 2026, beyond the MVP1 spec)

Each member other than the host may keep their own agenda for the meeting. The host's brief stays
the meeting's agenda; a private agenda adds to it for one person and never reaches anyone else.

| Endpoint | Who | Does |
|---|---|---|
| `PUT /anis/brief/private` | Members, not the host (403) | Same body as `PUT /anis/brief`. Keyed on the caller's own user id. Refused once the room is closed. Audited with counts only (`anis.private_brief.update`). |
| `GET /anis/brief/private?room_uid=` | The owner | Your points with the Clerk's states and your alerts, or `data: null`. There is no way to read someone else's. |

Vault tables (migration `20261217120000_add_anis_private_agenda`): `room_private_brief`,
`room_private_item`, `anis_private_alert`. Separate from `room_brief` on purpose, so no shared read
(`GET /anis/brief`, the Scribe, the recap, the host's alerts) can return a private point.

How the red lines still hold:
- Red line 1: in the room's vault, like the host's brief. Red line 2: the Clerk (rules, no model)
  follows it; Voice reads it on the local model.
- The Clerk counts the host's points and every private agenda in one pass over the new phrases
  (keys `p<user_id>:<key>` inside the run). States, coverage audit (`anis.private_coverage`) and
  alerts (`anis_private_alert`, once per kind per owner, `anis.private_alert`) are per owner, sent
  on `mawiid.anis.v1` with `private: true` to the owner's identity only.
- Voice: `meeting_get_agenda`, `meeting_get_goals` and `meeting_get_briefing` add the asker's own
  points only for an `anis_voice` call with that asker (ids `mine:<key>`, `private: true`). The
  Citation Check accepts `mine:` ids of the asker only. The Scribe and the workflow get none.
- Red line 6: the end page's "Your private agenda" is built from the Clerk's states, not written
  by the model, and only its owner reads it, so it needs no confirmation. The shared recap is
  unchanged.
- Tests: `anis-private.test.ts` (owner-only reads, host refused, shared brief never contains it,
  separate counts, alerts to the owner only, Voice and Citation Check scoped to the asker).

## Cue suggestions (`POST /anis/cues`, `agents/anis/cues/`)

When a point is added to an agenda, Anis proposes cue words for it in English, French and Arabic; the
person adds the ones they want. Nothing is saved until then, and the Clerk still uses cues only, with
no model. In the book as a proposal (§7.1), to be approved by the team.

- Works before a meeting exists. Only the agents service calls the model: the web server leaves the
  title in Redis (`lib/anis-cues.lib.ts`), where it stays until it is read, 15 s at most.
- `anis_cues_clean` keeps short cues, each once, and drops words that fit any meeting ("project").
- In a meeting (`room_uid`) each request writes `ai_usage` and an audit row, counts only. Before one
  there is no vault: only `mawiid_agents_anis_cues_total` counts it.
- Without the model the editor says so, and cues are typed by hand.

## Which document wins

`MAWIID-AI-BOOK.md` (27 Nov 2026) wins over the MVP1 guideline wherever they disagree (team decision
of 21 Dec 2026). For Anis that sets: the coverage rule, the 0.45 confidence floor, the goal card at
7 minutes, the 15 s tick, 12 phrases for Voice, sampling (Voice 0.1 / 800, Scribe 0.1 / 2000), the
reason codes, goal cards for every participant, and the count of lines Scribe left out.

## Clerk (`agents/anis/clerk/`, run by `src/agents.ts`)

Coverage (book §7.1): a phrase that contains a **cue** as whole words covers the point. The cues are
the point's hints, separated by commas. Without a cue, a phrase that shares three content words with
the title marks it `touched`. So a point with no cue can never be covered; the editor says so.
A phrase whose `transcript_confidence` is under 0.45 is saved and is not coverage. The caption worker
sends it (Whisper's average word probability); a phrase without one counts.
`GET /anis/brief` returns, as `evidence`, the phrase and the cue that covered each point; the panel shows both.


- `clerk.ai.ts`: `clerk_analyze`, `clerk_due_alerts`, `clerk_wake_query`, ported from
  `frontend/src/lib/anis.js` with the same thresholds. `clerk.ai.test.ts` checks both agree.
- `clerk-room.ai.ts`: one run for one room. Reads the brief and the saved transcript (spoken
  text and its translations) from the vault: the whole transcript the first time, then only the
  phrases saved since the last run (counts kept in memory per room, `clerk_tally`), so long
  meetings and many rooms cost the same per tick. It reads everything again after a restart,
  when a point's title or hints change, when a counted phrase was removed, and for the last run
  of a closed room. It skips questions to Anis, writes each
  point's `state`, `hits`, `covered_span_ids` (transcript_segment_id) and `covered_at`, and saves
  due time alerts (`goal_open`) in `anis_alert`: from
  420 s before the planned end (`ANIS_WARN_SECONDS`), one card for each goal whose state is still
  `open`, critical ones first, once per goal. A touched goal gets none.
  The meeting clock is `room_started_at`. A Redis lock keeps one writer per room.
- `clerk-loop.ai.ts`: follows the rooms in `room_streams:active` (any room with a stream or a
  brief) with the `anis` consumer group on `room:{uid}:events`. Runs on new phrases, otherwise
  every 15 s; after `room.closed` it runs once more when the transcript is sealed, then stops
  following the room. It then puts `room.sealed` on the room stream, once per room (a Redis
  marker), without making the room active again (guideline §8.1). Each run also returns the
  seal time from the vault (`room_closed_at` + grace), so a restarted service that never read
  `room.closed` still lets go of a sealed room.

Run it: `bun run dev:agents` (local), or the `agents` service in `infra/compose/docker-compose.yml`.

## Delivery (`mawiid.anis.v1`, `agents/anis/clerk/clerk-deliver.ai.ts`)

After each run the agents service sends the goal cards to every active member of the meeting (book
§6) and the point states to the host only; a private agenda's go to its owner only:

| Event | When | Carries |
|---|---|---|
| `anis.alert` | A new alert was saved | id, kind, severity, title, text, item keys, `goals` (the one goal: `goal_id`, `title`, `state`), minutes left |
| `anis.items` | A point's state changed | `{ key, state, hits }` per point, no titles |

Flat events with a `type`, like the other LiveKit topics (types in `packages/contracts/src/room.ts`).
The browser accepts them only from the server (no participant). A lost packet loses nothing:
`GET /anis/brief` returns the states and the saved alerts.

In the panel (`useAnis`): a point shows the further of the browser's and the server's
state (a manual mark wins), so points covered while the host's captions were off still show.
The browser does not know a caption's confidence, so for a phrase heard badly it can show a point
covered that the server does not count. Each goal's card shows once, whichever of the page or the server is first.

Where the transcript comes from: the caption worker (`services/ai`) in agents mode (guideline
§8.1). The backend dispatches it when the LiveKit room is created (`lib_livekit_translator`,
metadata `{room_uid, agents: true}`), and it saves what signed-in people say even while nobody
has captions on (finished phrases only, no partials, no translation unless someone reads
captions in another language). `MAWIID_AGENTS_MODE=0` turns this off: Anis then hears only
what is said while someone has captions on.

## Anis Voice (`agents/anis/voice/`, `agents/tools/anis_tool/`)

| Endpoint | Who | Does |
|---|---|---|
| `POST /anis/ask` | Room members | Saves the question in the vault (`anis_question`) and puts its id on the room stream (`anis.question`, no text). 503 `agents-unavailable` when Voice is not running, 429 for a second question within 3 s. |
| `GET /anis/ask?room_uid=&anis_question_uid=` | The asker only | Status (`pending`, `answered`, `failed`) and the answer. |

The agents service reads `anis.question` with its own consumer group (`anis_voice`), three model
calls at a time, and for each question:

1. `agent_anis_voice` (VoltAgent, no memory): the `anis_voice` profile's prompt
   (`anis-voice.prompt.agent.ts`, a draft for Sagin), its six tools only (Tool Broker), the
   answer schema forced by vLLM and checked by zod, one retry. The whole answer has 8 s
   (`AI_ANIS_VOICE_TIMEOUT_MS`), counted from the question, so time waiting for a model slot
   counts; past it the answer is `model_unavailable` (below).
2. `ai_citation_check`: every span_id must be a phrase this answer was given (book §5) and every goal_id a point
   of its brief; the rest is dropped and listed in `not_sure` with the reason.
3. Saved: the answer, an `ai_usage` row (model, tokens, latency, outcome; no prompt), an audit row.
4. Sent to the asker only on `mawiid.anis.v1` (`anis.answer`).

Never a guess. These codes can stand in `not_sure[].reason`; the page writes the sentence:

- `model_unavailable`: a timeout or an error. `answer` is empty, and `covered` / `uncovered` are
  the Clerk's lists (rules, no model), with the asker's own private points. Status `failed`;
  `ai_usage` keeps `timeout` or `error`.
- `citation`: nothing in this meeting backs the claim, which was left out. An answer with no phrase and
  no goal behind it is not shown at all (red line 7), except on what the platform itself knows: the
  clock, the people, the brief (`anis_voice_platform_question`).
- `schema`: the model did not answer in the expected form.
- `needs_azimuth`: the question needs company data. Either the model says so, or the router would
  send it to Azimuth (its name, or a data question with a term of the approved catalog), and the
  answer cites nothing from this meeting: its text is then dropped. An answer that cites the
  meeting stands. Status `answered`. Voice does not call Azimuth.

 Each tool call is audited (`ai.tool.call` / `ai.tool.denied`, ids only).

The tools (`meeting_get_agenda`, `_goals`, `_briefing`, `_search_transcript`, `_roster`, `_clock`)
are read-only and take the room from the platform context, never from the model. Search is
keyword scoring over the spoken text and its saved translations, at most 20 spans. The roster
marks each person `in_room` from the LiveKit webhook (`participant_joined` / `participant_left`,
guideline §8.2), kept in Redis at `room:{uid}:present` (one field per LiveKit participant, so
two tabs count once) and cleared when the room closes.

Push-to-talk (book §10), in private: while the microphone button of the ask box is held, only the
caption worker hears you (`frontend/src/services/privateQuestion.js`, `RoomPipeline.run_question`).
The meeting's microphone is muted and comes back after. Your voice goes out on a second track,
`mawiid.question`; the LiveKit server lets nobody but the worker receive it, and is told so before the
track exists. The worker sends the words to you alone on `mawiid.question.v1`: no captions, no
translation, nothing in the transcript, so a question never counts as coverage. From there it is a
question like a typed one. It never falls back to the open microphone: without a worker that announces
`mawiid.private_questions`, or when it does not pick the track up within 5 s, you are asked to type.

"Hey Anis, …" is still heard by everyone. Its phrase goes with `POST /anis/ask` as
`transcript_segment_ids` and is left out of coverage, answers and the recap ("did we cover FX?" does
not cover FX). A phrase counts only when it is the asker's own.
"Voice capture unavailable, type to Anis" shows when captions are on and no caption worker is in the
room.

Adel reads every question to Anis or Azimuth, typed or spoken (`adel_question_run`), with the same
detectors and clauses as the meeting. A flag on a question goes to the person who asked and nobody
else: it is marked `private`, left out of `GET /adel/flag`, and the audit, which the host can read,
only says that there was one. A question said aloud is a phrase of the meeting, and is watched there.

In the panel, a question goes to Voice; the page answers from what it heard when Voice is not
running or has not answered in 10 s. Cited phrases this page heard show as quotes.

Voice runs when `LOCAL_LLM_BASE_URL`, `LOCAL_LLM_MODEL` (and `LOCAL_LLM_BASE_API_KEY`) are set for the
agents service; the Clerk runs either way.

Language: Voice answers and Scribe writes the recap in English, whatever the language of the
meeting, unless the asker explicitly asks for another language. `ANIS_LANGUAGE` changes the
default for an install (for example `French`).

## Anis Scribe (`agents/anis/scribe/`)

When a room closes, `service_room_close` puts it in `anis:scribe:due` (a Redis sorted set, scored
by the time the transcript is sealed). The agents service takes due rooms one at a time:

1. The Clerk runs once more, for the final coverage.
2. The transcript is cut into 10-minute chunks. Questions to Anis are left out; Arabic and Darija
   phrases go to the model as their saved French or English translation, with their own span_id.
3. Per chunk, one `anis_scribe` call (no tools: the chunk, the goals and the roster are in the
   message; one retry) returns summary lines, decisions and action items, each citing spans. Two
   chunks run at a time (one model slot stays free for Voice), all within one 40 s deadline
   (`AI_ANIS_SCRIBE_TIMEOUT_MS`): with the 15 s seal, the draft is ready within 60 s of the end.
4. Merge in code: span_ids must belong to the chunk; a line without one is dropped (a decision with
   no span is not a decision, sign-off check 6); owners must be on the roster, else null; repeated
   lines merge. `uncovered_goals` come from the Clerk's states and `contributors` from the roster
   joined with who spoke, never from the model. There is no sentiment field.
5. Saved as `recap_draft` (status `draft`) with its `action_proposal` rows, one `ai_usage` row per
   chunk and an audit row with counts only. `tenant_id` is `MAWIID_TENANT_ID` (required outside
   `ENV=dev`).

A failed run is retried a minute later, five times at most; while the model is down it waits, and no try is used up. Scribe shares the three model slots
with Voice and goes last (`src/ai/slots.ai.ts`, guideline §5.5).

| Endpoint | Who | Does |
|---|---|---|
| `GET /anis/recap?room_uid=` | Room members | `pending` while Scribe drafts, then the draft for the host only; other members see the recap once the host confirms it (red line 6). Includes display names of owners and contributors. |
| `POST /anis/recap/confirm` | Host | `confirm` (optionally with edits: lines keep only span_ids of the meeting, and a summary line, decision or action item left with none is refused, 422 `recap-unbacked-line`; owners must be members; action items with `keep: false` are discarded) or `discard`. Pass the reviewed `recap_draft_version`; 409 `recap-changed` otherwise. Audited. |
| `GET /anis/recap/export?room_uid=` | Room members | The confirmed recap as Markdown (`{ file_name, markdown }`, kept action items only). 409 `recap-not-confirmed` before the host confirms. Audited (`anis.recap.export`). |

The meeting-ended page shows it (`AnisServerRecap`): the host ticks the action items to keep and
confirms or discards; others see the confirmed recap, and anyone can export it as Markdown once
confirmed. "Recap ready" (`anis.recap`, ids and status only) goes to the host when the draft is
ready and to every member when the host confirms or discards it; as the room has usually ended,
the end page also keeps checking for members while the host reviews. The browser recap stays below it.

### My meetings (`GET /anis/meetings`, page `/meetings`)

Someone who leaves a meeting early, or joins another one, no longer depends on the end page to
reach its recap. Each join (`POST /room/join`) records a `room_visit` row in the main database
(`user_id`, `room_uid`, last join time: ids only, best effort, a failed save never blocks the
join). `GET /anis/meetings?page=&take=` lists the caller's visits, newest first, and reads each
room from its own vault behind the usual membership check: rooms the caller was removed or banned
from, and deleted rooms, are left out. Each row carries the title, dates, role, the recap status
as GET /anis/recap would give it to the caller, `can_confirm`, `can_export` (confirmed only), and
for a participant the counts of their own private agenda. No recap body, no agenda titles: the
page opens a meeting with `AnisServerRecap` and `AnisPrivateRecap`, so the host confirms there,
members read and export the confirmed recap, and each participant sees their private agenda.
Nothing new leaves the tenant: the same endpoints, confirmed recaps only, each export audited.
`expires_at` is the day the meeting and its recap are deleted (`module/main/retention/readme.md`).
The host can reword or remove lines, and change a task's owner, before confirming.
Meetings joined before this change are not listed (there was no visit to record).
Tests: `src/module/tenant/anis/anis-meetings.test.ts`.

## Health and metrics (`src/ai/metrics.ai.ts`)

The agents service serves `GET /health` and `GET /metrics` on `AGENTS_HEALTH_PORT` (3200),
bound to `AGENTS_HEALTH_HOST` (127.0.0.1). Health is `ok`, `degraded` (the model does not answer:
the Clerk still works) or `unhealthy` (503: Redis down or the Clerk loop stalled for 60 s); the
compose healthcheck calls it. The model is probed every 30 s (`GET {LOCAL_LLM_BASE_URL}/models`,
across the tunnel). Metrics: loop passes and failures, Clerk runs and alerts by kind, Voice
answers by outcome and their time (histogram, target 8 s), Scribe runs by status, model up, model
calls in flight and queued. Labels are outcomes and kinds only, never a room or meeting text.

## Timeouts: different from the guideline's defaults, on purpose

Guideline §5.2 lists 15 s for `anis_voice` and 120 s per chunk for `anis_scribe`. The defaults here
are 8 s for the whole answer and 40 s for the whole draft, so that the acceptance targets hold:
a live answer within 8 s (§6.1) and, from the sprint plan, a recap within 60 s of the end. Both
are settings (`AI_ANIS_VOICE_TIMEOUT_MS`, `AI_ANIS_SCRIBE_TIMEOUT_MS`).

## Architecture constraints held in code

- Every Anis record carries `tenant_id` (`MAWIID_TENANT_ID`; required outside `ENV=dev`) and
  `agent`: `room_brief`, `anis_alert`, `anis_question`, `ai_usage`, `recap_draft`,
  `action_proposal`, and every audit row's metadata (architecture §3, §8).
- Every Anis audit row (brief, tool calls, answers, alerts, coverage, recap draft and confirm) is
  appended to the room's hash chain (`src/ai/audit.ai.ts`); `ai_audit_verify` finds an edited or
  removed row. A unique index on the link stops the chain forking (guideline §8.2, challenge 14).
- Both Clerk writes append audit (architecture §9.1).
- An answer may be empty when the list is the answer; it carries `question_id` (architecture §5.1).
- Temperature, token limit, timeout and the goal card lead are deployment settings
  (`AI_<PROFILE>_*`, `ANIS_WARN_SECONDS`; architecture §10).
- No meeting text in logs (red line 11): the agents use `ai_agent_logger` (`src/ai/log.ai.ts`)
  instead of VoltAgent's logger, which writes model error messages; failures are logged with ids,
  the reason and the error's name only (`ai_error_name`).
- The agents service refuses to start with `VOLTAGENT_*` keys set (no external agent telemetry,
  architecture §7.1) or without a tenant id.

## Not yet

- Manual marks ("done", "not yet") stay in the browser; the server Clerk does not see them.
- The Voice and Scribe prompts are drafts until Sagin approves them.

Test meetings in French and Darija (`src/ai/anis-meetings.test.ts`): each goes from the brief
through the Clerk, a live question, Scribe, the host's confirm and the export, and checks the red
lines (tenant id on every record and audit row, no meeting text in logs, usage or audit, an
unbroken audit chain, decisions only with span ids, export only after confirm).

Tests: `bun test agents src/ai src/module/tenant/anis`. End to end on a real Redis:
`MAWIID_TEST_REDIS_URL=redis://localhost:6379/15 bun test agents/anis/clerk/clerk-redis.test.ts agents/anis/voice/anis-voice-redis.test.ts`.
