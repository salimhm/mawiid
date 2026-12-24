import { t, type Static } from 'elysia'

const dto_gate_refusal = t.Union([
  t.Literal('no_view'),
  t.Literal('no_grant'),
  t.Literal('cap'),
  t.Literal('pack_block'),
  t.Literal('not_sure'),
  t.Literal('gate_unconfigured'),
])

const dto_gate_caller = {
  tenant_id: t.String({ minLength: 1, maxLength: 120 }),
  room_uid: t.String({ format: 'uuid' }),
  user_id: t.Integer({ minimum: 1 }),
}

export const dto_schema_gate_proposal = t.Object({
  accepted: t.Boolean(),
  query_id: t.Nullable(t.String()),
  view_id: t.Nullable(t.String()),
  grant_id: t.Nullable(t.String()),
  refusal: t.Nullable(dto_gate_refusal),
  reason: t.Nullable(t.String({ description: '`plan_invalid` with not_sure; the row cap with cap; null with gate_unconfigured.' })),
  expires_at: t.Nullable(t.String()),
})

export const dto_schema_gate_column = t.Object({
  name: t.String(),
  type: t.String(),
  unit: t.Nullable(t.String()),
  masked: t.Boolean(),
})

export const dto_schema_gate_result = t.Object({
  executed: t.Boolean(),
  query_id: t.String(),
  view_id: t.Nullable(t.String()),
  grant_id: t.Nullable(t.String()),
  columns: t.Array(dto_schema_gate_column),
  rows: t.Array(t.Record(t.String(), t.Union([t.String(), t.Number(), t.Null()]))),
  row_count: t.Integer(),
  truncated: t.Boolean(),
  masked_columns: t.Array(t.String()),
  duration_ms: t.Integer(),
  refusal: t.Nullable(dto_gate_refusal),
  reason: t.Nullable(t.String({ description: '`source_error` or `expired` with not_sure; the row cap, or `timeout`, with cap; null with gate_unconfigured.' })),
})

export const dto_schema_gate_status = t.Object({
  configured: t.Boolean({ description: 'False when the gate has no AZIMUTH_WAREHOUSE_URL: every question gets gate_unconfigured.' }),
})

export const dto_gate = {
  status: {
    detail: {
      tags: ['Gate'],
      summary: 'Tell Azimuth whether a warehouse is configured',
      description: 'Agents service only (bearer GATE_SERVICE_TOKEN). Azimuth calls it before anything else on each question.',
    },
    response: { 200: t.Object({ data: dto_schema_gate_status }) },
  },

  propose: {
    detail: {
      tags: ['Gate'],
      summary: 'Check a plan from Azimuth and return a single-use query_id',
      description:
        'Agents service only (bearer GATE_SERVICE_TOKEN). Checks, in order: tenant, warehouse configured, plan schema, view approved, grant (read by the gate), columns, masks, operators and values, limit. A refusal is a 200 with `accepted: false`.',
    },
    body: t.Object({ ...dto_gate_caller, plan: t.Unknown() }),
    response: { 200: t.Object({ data: dto_schema_gate_proposal }) },
  },

  execute: {
    detail: {
      tags: ['Gate'],
      summary: 'Run an accepted plan read-only and return masked rows',
      description:
        'Agents service only. Runs the compiled SELECT in a read-only transaction with a statement timeout (3 s). At most the row cap (50); a timeout is a cap refusal. Masked columns come back as pseudonyms. The query_id works once and expires after 60 s.',
    },
    body: t.Object({ ...dto_gate_caller, query_id: t.String({ minLength: 3, maxLength: 80 }) }),
    response: { 200: t.Object({ data: dto_schema_gate_result }) },
  },
}

export type type_gate_status = Static<typeof dto_schema_gate_status>
export type type_gate_proposal = Static<typeof dto_schema_gate_proposal>
export type type_gate_result = Static<typeof dto_schema_gate_result>
