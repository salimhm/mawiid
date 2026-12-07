# Anis: brief API and server Clerk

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

## Not yet

- Manual marks ("done", "not yet") stay in the browser; the server Clerk does not see them.
- Anis Voice, Scribe, and the six `meeting_*` model tools.

Tests: `bun test src/ai src/module/tenant/anis`. End to end on a real Redis:
`MAWIID_TEST_REDIS_URL=redis://localhost:6379/15 bun test src/ai/clerk/clerk-redis.test.ts`.
