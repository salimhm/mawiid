# Purpose Gate implementation

The gate is the only part of Mawiid that can read the company warehouse. Azimuth never writes SQL and never holds the warehouse credential: it sends a plan (view, columns, filters, order, limit, purpose), the gate checks it against the catalog and the asker's grants, compiles it, and runs it read-only. It is a separate process (`src/gate.ts`), reached only by the agents service.

## Implemented

- `src/gate.ts`: the gate process (Elysia). Needs `AZIMUTH_WAREHOUSE_URL`, `GATE_SERVICE_TOKEN` (at least 32 characters) and `TURSODB_URL` (catalog and audit); refuses to start otherwise. It does not load the backend's env checks.
- `src/storage/warehouse.storage.ts`: the warehouse client. Postgres: every query in its own `READ ONLY` transaction with `SET LOCAL statement_timeout`. SQLite (dev and tests): `PRAGMA query_only = ON`.
- `POST /gate/propose` checks, in order:
  1. tenant (`tenant_id` must be this install's `MAWIID_TENANT_ID`, else 403);
  2. plan shape (else `not_sure`, reason `plan_invalid`);
  3. the view exists and is `approved` (else `no_view`);
  4. the asker has a grant on it, read by the gate itself: a user grant, or a grant to one of the user's departments in the view's organization (else `no_grant`);
  5. columns exist; filters only on filterable, unmasked columns, with an operator that fits the type and the right number of values; values parse (numbers, `YYYY-MM-DD` dates, quarters such as `2026-q3` or `Q3 2026` normalized to `2026-Q3`, text matched to the catalog spelling ignoring case and accents); no ordering by a masked column (else `not_sure`, `plan_invalid`);
  6. `limit` at most the row cap (else `cap`, reason = the cap).
  Then it compiles one `SELECT` with quoted catalog identifiers and bound parameters only (`$1`, `$2`…), always with a `LIMIT`, and returns a single-use `query_id` valid 60 s.
- `POST /gate/execute` runs that query once (the id is deleted on use), for the same tenant, room and user only (403 otherwise). Without an order, more than the cap rows is a `cap` refusal with no rows; with an order, it returns the top `limit` rows and `truncated: true`. Cells are typed by the catalog (Postgres `numeric` text becomes a number). Masked columns come back as pseudonyms (`top_client_e9ed2a`, keyed HMAC, a new key at each gate start). Timeout: `not_sure`, `timeout`; other warehouse errors: `not_sure`, `source_error` (only the error name is logged).
- Audit in the room's vault for every decision: `gate.query.accepted`, `gate.query.refused`, `gate.query.executed` (agent `gate`), ids and counts only: no plan values, no rows.
- `GET /health`: `{ "status": "ok" }`, no token.
- Compose: service `gate` (profile `azimuth`) with `.env.production` and `.env.gate`; demo warehouse `warehouse` (profile `azimuth-demo`, Postgres 17, `infra/compose/warehouse-demo/init.sql`, read-only role `mawiid_gate_ro` that can read only `analytics.v_sales_by_city_quarter`).

## Missing

- `pack_block`: the gate does not read Adel's packs yet.
- One warehouse per install. No per-organization warehouse URL.
- The pseudonym key is in memory: the same client gets a new pseudonym after a gate restart.

## Environment

| Variable                  | Where                         | Notes                                                        |
| ------------------------- | ----------------------------- | ------------------------------------------------------------ |
| `AZIMUTH_WAREHOUSE_URL`   | `.env.gate` only              | `postgres://` read-only role, or `sqlite://` / `file:` in dev |
| `GATE_SERVICE_TOKEN`      | `.env.gate` and `.env.agents` | Same value in both, at least 32 characters                   |
| `TURSODB_URL`, Turso token, `MAWIID_TENANT_ID` | `.env.production` / root `.env` | Catalog, vault routes and audit           |
| `AZIMUTH_ROW_CAP`         | `.env.gate`                   | Default and maximum 200                                      |
| `AZIMUTH_GATE_TIMEOUT_MS` | `.env.gate`                   | Default 10000                                                |
| `GATE_PORT`, `GATE_HOST`  | `.env.gate`                   | Default `3100`, `127.0.0.1` (`0.0.0.0` in compose)           |

The agents service refuses to start if it sees `AZIMUTH_WAREHOUSE_URL`.

## Endpoints

Both endpoints need `Authorization: Bearer <GATE_SERVICE_TOKEN>`; only the agents service has it. A refusal is a `200` with `accepted: false` or `executed: false`.

### `POST /gate/propose`

```http
POST /gate/propose
Authorization: Bearer <GATE_SERVICE_TOKEN>
Content-Type: application/json

{
  "tenant_id": "acme",
  "room_uid": "7d0f6c1e-3b8a-4c2e-9f1d-2a6b5c4d3e21",
  "user_id": 12,
  "plan": {
    "view_id": "sales_by_city_quarter",
    "columns": ["city", "quarter", "total_sales_mad"],
    "filters": [
      { "column": "city", "op": "eq", "value": ["Casablanca"] },
      { "column": "quarter", "op": "eq", "value": ["2026-Q3"] }
    ],
    "order_by": null,
    "limit": 5,
    "purpose": "Q3 2026 sales of Casablanca, asked in a meeting"
  }
}
```

Expected `200`:

```json
{
  "data": {
    "accepted": true,
    "query_id": "q_1adb31f8455e4020",
    "view_id": "sales_by_city_quarter",
    "grant_id": "grant_3f9c2a71b0de",
    "refusal": null,
    "reason": null,
    "expires_at": "2026-12-11T10:16:02.120Z"
  }
}
```

Refused (`200`), for example a user without a grant:

```json
{
  "data": {
    "accepted": false,
    "query_id": null,
    "view_id": "sales_by_city_quarter",
    "grant_id": null,
    "refusal": "no_grant",
    "reason": null,
    "expires_at": null
  }
}
```

### `POST /gate/execute`

```http
POST /gate/execute
Authorization: Bearer <GATE_SERVICE_TOKEN>
Content-Type: application/json

{
  "tenant_id": "acme",
  "room_uid": "7d0f6c1e-3b8a-4c2e-9f1d-2a6b5c4d3e21",
  "user_id": 12,
  "query_id": "q_1adb31f8455e4020"
}
```

Expected `200`:

```json
{
  "data": {
    "executed": true,
    "query_id": "q_1adb31f8455e4020",
    "view_id": "sales_by_city_quarter",
    "grant_id": "grant_3f9c2a71b0de",
    "columns": [
      { "name": "city", "type": "text", "unit": null, "masked": false },
      { "name": "quarter", "type": "quarter", "unit": null, "masked": false },
      { "name": "total_sales_mad", "type": "money", "unit": "MAD", "masked": false }
    ],
    "rows": [{ "city": "Casablanca", "quarter": "2026-Q3", "total_sales_mad": 4812300 }],
    "row_count": 1,
    "truncated": false,
    "masked_columns": [],
    "duration_ms": 14,
    "refusal": null,
    "reason": null
  }
}
```

Used twice or after 60 s: `executed: false`, `refusal: "not_sure"`, `reason: "expired"`.

Errors:

| Status | Code               | When                                                         |
| ------ | ------------------ | ------------------------------------------------------------ |
| 401    | `unauthorized`     | Missing or wrong gate token                                  |
| 403    | `forbidden`        | Another tenant, or a `query_id` issued to another room or user |
| 422    | `validation-error` | Body shape (missing caller fields, invalid `room_uid`)        |

## How to test

- Tests (from `apps/backend`): `bun test src/module/main/gate`. They cover the compiler, every refusal, single use, expiry, caller binding, masking, the cap, top-N, timeout and source errors, the token, and the audit chain.
- Dev with SQLite: put `AZIMUTH_WAREHOUSE_URL=sqlite:///absolute/path/warehouse.db` in a root `.env.gate`, set `GATE_SERVICE_TOKEN` in the root `.env`, run `bun run dev:gate`. Expected log: `gate listening on http://127.0.0.1:3100 (sqlite warehouse, cap 200 rows, 10000 ms)`.
- Dev with the demo Postgres: copy `infra/compose/.env.warehouse.example` to `.env.warehouse` and set the passwords, then `docker compose --profile azimuth-demo up -d warehouse`. For a host-side gate, run the same image with a local port instead (`docker run -e POSTGRES_PASSWORD=… -e WAREHOUSE_RO_PASSWORD=… -v $PWD/infra/compose/warehouse-demo/init.sql:/docker-entrypoint-initdb.d/init.sql:ro -p 127.0.0.1:55432:5432 postgres:17-alpine`) and use `postgres://mawiid_gate_ro:<password>@127.0.0.1:55432/postgres`.
- Production: create `infra/compose/.env.gate` from the example, put the same token in `.env.agents`, then `docker compose --profile azimuth up -d gate agents`.
- Checked by hand against Postgres 17 with `init.sql` (11 Dec): the view returns Casablanca 2026-Q3 = 4 812 300; `CREATE` and `INSERT` fail with 25006 (read-only), the base table `analytics.sale` with 42501, a slow query with 57014 (`timeout`).
