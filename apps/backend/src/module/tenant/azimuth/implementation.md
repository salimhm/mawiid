# Azimuth implementation

Azimuth answers questions about company figures during a meeting ("combien on a vendu à Casablanca au T3 ?"). It reads only approved catalog views, through the Purpose Gate, with the asker's own grants. This module is the HTTP side; the agent is in `agents/azimuth/`, the gate in `src/module/main/gate/`, the catalog in `src/module/main/azimuth/`.

## Implemented

- `POST /azimuth/ask`: a room member asks a question. It is saved in the room's vault (`azimuth_query`, status `pending`) and queued on the room stream as `azimuth.question` with ids only (`room_uid`, `azimuth_query_uid`, `user_id`), never the text.
- The agents service answers it (`agents/azimuth/azimuth-loop.ai.ts`, consumer group `azimuth`) through `ai_workflow` with `addressed: 'azimuth'`. The answer goes to the asker only, on LiveKit topic `mawiid.azimuth.v1` (event `azimuth.answer`), and can be read again with `GET /azimuth/ask`.
- Checks, in order: signed in (401), room member (403), room not closed (410), Azimuth running (503, Redis key `agents:azimuth:alive`, refreshed by the agents service on every pass, 60 s), one question per user and room every 3 s (429).
- `transcript_segment_id` (optional): the phrase the question was spoken in. It must be the asker's own phrase (404 otherwise). For an Arabic question, its French or English translation is added for the term match and the planner.
- Language of the answer (`en`, `fr`, `ar`): Arabic script gives `ar`; otherwise French and English words are counted; then the phrase's language, then the user's `user_language`; else `en`.
- The answer is saved once (only while `pending`), in one transaction with the `ai_usage` rows and an audit row `azimuth.answer` (ids and counts only, no text, no figures).
- Table `azimuth_query` (tenant migration `20261211120000_add_azimuth_query`): question, language, status, plan, view, grant and gate query ids, row count, masked columns, refusal, answer, duration.
- Shared types in `packages/contracts/src/room.ts`: `room_topic.azimuth`, `room_stream_event.azimuth_question`, `type_azimuth_answer`, `type_azimuth_refusal`, `type_room_event_azimuth_answer`.

## Missing

- Frontend: the "Azimuth, …" wake words in the voice path that call `POST /azimuth/ask`, the answer card, and the listener on `mawiid.azimuth.v1`.
- `pack_block` (a compliance pack blocking a view) and Adel reading Azimuth answers: later, as planned. The refusal value exists in the contract but is never sent yet.
- The planner and speaker prompts are drafts (planner `draft-2026-12-18`, speaker `draft-2026-12-11`) until Sagin approves them.
- No admin endpoints for views and grants: use `bun run azimuth:seed` (see `src/module/main/azimuth/implementation.md`).

## Endpoints

### `POST /azimuth/ask`

- Auth: `Authorization: Bearer <access_token>`, member of the room.
- Body:

| Field                   | Type   | Required | Rules                                                   |
| ----------------------- | ------ | -------- | ------------------------------------------------------- |
| `room_uid`              | string | yes      | UUID of a live room you are a member of                 |
| `question`              | string | yes      | 2 to 500 characters                                     |
| `transcript_segment_id` | string | no       | The phrase the question was spoken in; must be your own |

Example request:

```http
POST /azimuth/ask
Authorization: Bearer <access_token>
Content-Type: application/json

{
  "room_uid": "7d0f6c1e-3b8a-4c2e-9f1d-2a6b5c4d3e21",
  "question": "Azimuth, combien on a vendu à Casablanca au T3 2026 ?"
}
```

Expected `200` (the question is queued, the answer comes later):

```json
{
  "data": {
    "azimuth_query_uid": "0b6f3d1a-8e2c-4f7b-9a51-3c2d1e0f4a6b",
    "status": "pending",
    "language": "fr",
    "answer": null,
    "created_at": "2026-12-11T10:15:02.120Z",
    "answered_at": null
  }
}
```

The asker then receives on `mawiid.azimuth.v1`:

```json
{
  "type": "azimuth.answer",
  "room_uid": "7d0f6c1e-3b8a-4c2e-9f1d-2a6b5c4d3e21",
  "azimuth_query_uid": "0b6f3d1a-8e2c-4f7b-9a51-3c2d1e0f4a6b",
  "status": "answered",
  "view_title": "Ventes par ville et trimestre",
  "question_id": "0b6f3d1a-8e2c-4f7b-9a51-3c2d1e0f4a6b",
  "answer": "Au T3 2026, Casablanca a vendu 4 812 300 MAD. Source : Ventes par ville et trimestre · 1 ligne.",
  "view_id": "sales_by_city_quarter",
  "grant_id": "grant_3f9c2a71b0de",
  "query_id": "q_1adb31f8455e4020",
  "row_count": 1,
  "masked_columns": [],
  "span": "none",
  "refusal": null
}
```

Errors:

| Status | Code                 | When                                                          |
| ------ | -------------------- | ------------------------------------------------------------- |
| 401    | `invalid-token`      | Missing or invalid access token                               |
| 403    | `forbidden`          | Not a member of the room                                      |
| 404    | `room-not-found`     | Unknown room                                                  |
| 404    | `not-found`          | `transcript_segment_id` is not one of your phrases in the room |
| 410    | `room-closed`        | The meeting has ended                                         |
| 422    | `validation-error`   | Invalid `room_uid`, question shorter than 2 or over 500 characters |
| 429    | `too-many-requests`  | Another question from you in this room less than 3 s ago      |
| 503    | `agents-unavailable` | The agents service is not running Azimuth (no gate token, or stopped) |

### `GET /azimuth/ask`

- Auth: `Authorization: Bearer <access_token>`. Only the person who asked can read it.
- Query: `room_uid` (UUID), `azimuth_query_uid` (UUID).

Example request:

```http
GET /azimuth/ask?room_uid=7d0f6c1e-3b8a-4c2e-9f1d-2a6b5c4d3e21&azimuth_query_uid=0b6f3d1a-8e2c-4f7b-9a51-3c2d1e0f4a6b
Authorization: Bearer <access_token>
```

Expected `200`:

```json
{
  "data": {
    "azimuth_query_uid": "0b6f3d1a-8e2c-4f7b-9a51-3c2d1e0f4a6b",
    "status": "answered",
    "language": "fr",
    "answer": {
      "question_id": "0b6f3d1a-8e2c-4f7b-9a51-3c2d1e0f4a6b",
      "answer": "Au T3 2026, Casablanca a vendu 4 812 300 MAD. Source : Ventes par ville et trimestre · 1 ligne.",
      "view_id": "sales_by_city_quarter",
      "grant_id": "grant_3f9c2a71b0de",
      "query_id": "q_1adb31f8455e4020",
      "row_count": 1,
      "masked_columns": [],
      "span": "none",
      "refusal": null
    },
    "created_at": "2026-12-11T10:15:02.120Z",
    "answered_at": "2026-12-11T10:15:05.480Z"
  }
}
```

`status` is `pending` until the answer is saved, `answered` for an answer or a refusal, and `failed` for a `not_sure` after a timeout or an error.

Errors: 401 `invalid-token`, 403 `forbidden` (not a member), 404 `room-not-found`, 404 `not-found` (unknown question, or asked by someone else), 422 `validation-error`.

### Refusals

A refusal is a normal answer (`refusal` is set, `answer` holds the fixed sentence). Examples in French:

| `refusal`    | When                                                                                   | `answer`                                                                                     |
| ------------ | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `gate_unconfigured` | The gate has no warehouse (the pilot setting). Comes first, for every question  | Azimuth n'est pas encore connecté aux données de l'entreprise. Je n'estime pas de chiffres à partir de la réunion. |
| `no_view`    | No approved view you can read covers the question                                      | Aucune vue approuvée ne répond à cette question. Je n'estime pas de chiffres à partir de la réunion. |
| `no_grant`   | The question matches an approved view, but you have no grant on it                     | Vous n'avez pas accès à « Masse salariale par département ». Demandez à votre administrateur. |
| `cap`        | More than 50 rows without a ranking                                                    | Le résultat dépasse 50 lignes. Précisez la question, par exemple par city ou quarter.         |
| `cap`        | The warehouse took more than 3 s (outcome `cap_timeout`)                               | Cette requête prend trop de temps. Précisez la question, par exemple par city ou quarter.     |
| `not_sure`   | The plan is invalid, the model or the warehouse failed, the question is unclear         | Je ne suis pas sûr : la source de données a renvoyé une erreur.                              |
| `pack_block` | Not used yet                                                                           |                                                                                              |

No answer is ever estimated: every figure in an answer comes from the gate's rows, written by code.

## How to test

- Tests (from `apps/backend`): `bun test src/module/tenant/azimuth agents/azimuth src/module/main/gate agents/tools/azimuth_tool agents/workflow`.
- With Qwen3, no meeting needed: `bun run azimuth:check` (see `agents/implementation.md`).
- End to end on a dev setup:
  1. `bun run db:deploy:main` (main migration `20261211120000_add_azimuth_catalog`); the vault migration runs on the room's first use.
  2. `bun run azimuth:seed --organization <id> --department <id>` (or `--user <id>`).
  3. Start the gate (`bun run dev:gate`, see `src/module/main/gate/implementation.md`), then `bun run dev:agents` with `PURPOSE_GATE_URL` and `GATE_SERVICE_TOKEN` in the root `.env`. The agents log `azimuth on`.
  4. In a live room, send the request above as a member of the granted department. `GET /azimuth/ask` shows `answered` within about 10 s, with the figure from the warehouse.
  5. Ask as a member without a grant: `refusal: "no_grant"`. Ask about a city that is not in the view: `not_sure` or a "no row matches" sentence, never a made-up figure.
