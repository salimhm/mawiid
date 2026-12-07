# Anis: brief API, server Clerk and Voice

AI agents guideline MVP1 §6.1, §7.1, §8.3. Anis's reliable part is rules, not the model.

## Brief (this module)

| Endpoint | Who | Does |
|---|---|---|
| `PUT /anis/brief` | Host | Saves goal, planned minutes and agenda points (at most 12, in order). Points are matched by `room_agenda_item_key`, so their Clerk state survives edits; points left out are soft-deleted. Refused once the room is closed. Audited with counts only. |
| `GET /anis/brief?room_uid=` | Room members | The brief and each point's state as the Clerk last saw it, or `data: null`. |

Vault tables (migration `20261207120000_add_anis_brief`, applied to older vaults on first use):
`room_brief`, `room_agenda_item`, `anis_alert`.

The frontend saves the host's brief here (`useAnis`, `isHost`); other people's briefs stay on
their device. The browser analysis remains the instant preview.

## Clerk (`src/ai/clerk/`, run by `src/agents.ts`)

- `clerk.ai.ts`: `clerk_analyze`, `clerk_due_alerts`, `clerk_wake_query`, ported from
  `frontend/src/lib/anis.js` with the same thresholds. `clerk.ai.test.ts` checks both agree.
- `clerk-room.ai.ts`: one run for one room. Reads the brief and the whole saved transcript
  (spoken text and its translations) from the vault, skips questions to Anis, writes each
  point's `state`, `hits`, `covered_span_ids` (transcript_segment_id) and `covered_at`, and saves
  due time alerts (`halfway`, `closing`, `overtime`) for the host in `anis_alert`, once per kind.
  The meeting clock is `room_started_at`. A Redis lock keeps one writer per room.
- `clerk-loop.ai.ts`: follows the rooms in `room_streams:active` (any room with a stream or a
  brief) with the `anis` consumer group on `room:{uid}:events`. Runs on new phrases, otherwise
  every 30 s; after `room.closed` it runs once more when the transcript is sealed, then stops
  following the room.

Run it: `bun run dev:agents` (local), or the `agents` service in `infra/compose/docker-compose.yml`.

## Delivery (`mawiid.anis.v1`, `src/ai/clerk/clerk-deliver.ai.ts`)

After each run the agents service sends, to the host's identity only:

| Event | When | Carries |
|---|---|---|
| `anis.alert` | A new alert was saved | id, kind, severity, title, text, item keys, minutes left |
| `anis.items` | A point's state changed | `{ key, state, hits }` per point, no titles |

Flat events with a `type`, like the other LiveKit topics (types in `packages/contracts/src/room.ts`).
The browser accepts them only from the server (no participant). A lost packet loses nothing:
`GET /anis/brief` returns the states and, to the host, the saved alerts.

In the panel (`useAnis`, host only): a point shows the further of the browser's and the server's
state (a manual mark wins), so points covered while the host's captions were off still show.
Each alert kind shows once, whichever of the page or the server is first.

## Anis Voice (`src/ai/agent/`, `src/ai/tool/meeting/`)

| Endpoint | Who | Does |
|---|---|---|
| `POST /anis/ask` | Room members | Saves the question in the vault (`anis_question`) and puts its id on the room stream (`anis.question`, no text). 503 `agents-unavailable` when Voice is not running, 429 for a second question within 3 s. |
| `GET /anis/ask?room_uid=&anis_question_uid=` | The asker only | Status (`pending`, `answered`, `failed`) and the answer. |

The agents service reads `anis.question` with its own consumer group (`anis_voice`), three model
calls at a time, and for each question:

1. `agent_anis_voice` (VoltAgent, no memory): the `anis_voice` profile's prompt
   (`anis-voice.prompt.agent.ts`, a draft for Sagin), its six tools only (Tool Broker), the
   answer schema forced by vLLM and checked by zod, 15 s, one retry.
2. `ai_citation_check`: every span_id must be a phrase of this meeting and every goal_id a point
   of its brief; the rest is dropped and listed in `not_sure` with the reason.
3. Saved: the answer, an `ai_usage` row (model, tokens, latency, outcome; no prompt), an audit row.
4. Sent to the asker only on `mawiid.anis.v1` (`anis.answer`).

A timeout, an error or an answer outside the schema gives `not_sure` with the reason, never a
guess. Each tool call is audited (`ai.tool.call` / `ai.tool.denied`, ids only).

The tools (`meeting_get_agenda`, `_goals`, `_briefing`, `_search_transcript`, `_roster`, `_clock`)
are read-only and take the room from the platform context, never from the model. Search is
keyword scoring over the spoken text and its saved translations, at most 20 spans.

In the panel, a question goes to Voice; the page answers from what it heard when Voice is not
running or has not answered in 20 s. Cited phrases this page heard show as quotes.

Voice runs when `LOCAL_LLM_BASE_URL`, `LOCAL_LLM_MODEL` (and `LOCAL_LLM_API_KEY`) are set for the
agents service; the Clerk runs either way.

## Not yet

- Manual marks ("done", "not yet") stay in the browser; the server Clerk does not see them.
- The prompt is a draft until Sagin approves it.
- Scribe (the recap) and its confirm step.

Tests: `bun test src/ai src/module/tenant/anis`. End to end on a real Redis:
`MAWIID_TEST_REDIS_URL=redis://localhost:6379/15 bun test src/ai/clerk/clerk-redis.test.ts src/ai/agent/anis-voice-redis.test.ts`.
