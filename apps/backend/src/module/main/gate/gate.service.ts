import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { Static } from 'elysia'
import type { create_database_client } from '@db/client.db'
import { lib_error } from '@lib/error.lib'
import { ai_audit_append } from '@ai/audit.ai'
import { ai_error_name } from '@ai/log.ai'
import { schema_azimuth_plan, azimuth_filter_ops, azimuth_gate_timeout_ms, azimuth_row_cap, type type_azimuth_column, type type_azimuth_plan } from '@agents/constant/types'
import { service_azimuth_catalog, type azimuth_catalog_view } from '@module/main/azimuth/azimuth-catalog.service'
import { service_room_route } from '@module/main/participants/room-route.service'
import { service_vault_migration } from '@module/main/vault/vault-migration.service'
import { service_gate_compile, type gate_compiled, type gate_plan } from '@module/main/gate/gate-compile.service'
import type { dto_gate, type_gate_proposal, type_gate_result } from '@module/main/gate/gate.dto'
import type { warehouse_client } from '@storage/warehouse.storage'

type database_client = ReturnType<typeof create_database_client>
type gate_refusal = NonNullable<type_gate_proposal['refusal']>

export type gate_config = {
  tenant_id: string
  token: string
  row_cap: number
  timeout_ms: number
  query_ttl_ms: number
}

type gate_pending = {
  query_id: string
  tenant_id: string
  room_uid: string
  user_id: number
  view: azimuth_catalog_view
  grant_id: string
  plan: gate_plan
  compiled: gate_compiled
  expires_at: number
}

export type gate_state = {
  config: gate_config
  pending: Map<string, gate_pending>
  key: Buffer
  token_hash: Buffer
}

const gate_timeout = Symbol('gate_timeout')

function gate_hash(value: string) {
  return createHash('sha256').update(value).digest()
}

export function create_gate_state(config: Partial<gate_config> & Pick<gate_config, 'tenant_id' | 'token'>): gate_state {
  const full: gate_config = {
    tenant_id: config.tenant_id,
    token: config.token,
    row_cap: Math.max(1, Math.min(config.row_cap ?? azimuth_row_cap, azimuth_row_cap)),
    timeout_ms: Math.max(1, Math.min(config.timeout_ms ?? azimuth_gate_timeout_ms, azimuth_gate_timeout_ms)),
    query_ttl_ms: config.query_ttl_ms ?? 60_000,
  }
  return { config: full, pending: new Map(), key: randomBytes(32), token_hash: gate_hash(full.token) }
}

function gate_fold(text: string) {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').trim().toLowerCase()
}

function gate_value(column: type_azimuth_column, raw: string): string | number | null {
  const text = raw.trim()
  if (!text) return null
  if (column.type === 'number' || column.type === 'money') {
    const plain = text.replace(/[\s  _]/g, '')
    return /^-?\d+(?:\.\d+)?$/.test(plain) ? Number(plain) : null
  }
  if (column.type === 'date') return /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(text)) ? text : null
  if (column.type === 'quarter') {
    const year_first = text.match(/^(\d{4})\s*-?\s*[QqTt]([1-4])$/)
    if (year_first) return `${year_first[1]}-Q${year_first[2]}`
    const quarter_first = text.match(/^[QqTt]([1-4])\s*-?\s*(\d{4})$/)
    return quarter_first ? `${quarter_first[2]}-Q${quarter_first[1]}` : null
  }
  if (!column.values) return text
  const folded = gate_fold(text)
  return column.values.find((value) => gate_fold(value) === folded) ?? null
}

export function gate_plan_check(plan: type_azimuth_plan, view: azimuth_catalog_view): { ok: true; plan: gate_plan } | { ok: false; detail: string } {
  const columns = new Map(view.columns.map((column) => [column.name, column]))
  const selected = [...new Set(plan.columns)]
  if (selected.some((name) => !columns.has(name))) return { ok: false, detail: 'column' }
  const filters: gate_plan['filters'] = []
  for (const filter of plan.filters) {
    const column = columns.get(filter.column)
    if (!column || !column.filterable || column.masked) return { ok: false, detail: 'filter_column' }
    if (!azimuth_filter_ops[column.type].includes(filter.op)) return { ok: false, detail: 'filter_op' }
    const arity = filter.op === 'in' ? filter.value.length >= 1 : filter.value.length === 1
    if (!arity) return { ok: false, detail: 'filter_arity' }
    const value = filter.value.map((raw) => gate_value(column, raw))
    if (value.some((entry) => entry === null)) return { ok: false, detail: 'filter_value' }
    filters.push({ column: filter.column, op: filter.op, value: value as (string | number)[] })
  }
  if (plan.order_by) {
    const column = columns.get(plan.order_by.column)
    if (!column || column.masked) return { ok: false, detail: 'order_by' }
  }
  return { ok: true, plan: { view_id: plan.view_id, columns: selected, filters, order_by: plan.order_by, limit: plan.limit, purpose: plan.purpose } }
}

function gate_cell(column: type_azimuth_column, value: unknown): string | number | null {
  if (value === null || value === undefined) return null
  if (column.type === 'number' || column.type === 'money') {
    const number = typeof value === 'bigint' ? Number(value) : Number(value)
    return Number.isFinite(number) ? number : String(value)
  }
  if (value instanceof Date) return column.type === 'date' ? value.toISOString().slice(0, 10) : value.toISOString()
  return String(value)
}

function gate_pseudonym(state: gate_state, column: string, value: string | number) {
  return `${column}_${createHmac('sha256', state.key).update(`${column}\u0000${value}`).digest('hex').slice(0, 6)}`
}

async function gate_audit(
  database: database_client,
  caller: { room_uid: string; user_id: number },
  action: 'gate.query.accepted' | 'gate.query.refused' | 'gate.query.executed',
  metadata: Record<string, unknown>,
) {
  const vault = await service_room_route.find(caller.room_uid, database, null)
  await service_vault_migration.run(caller.room_uid, database, async () => {
    const room = await vault.room.findFirst({ where: { room_uid: caller.room_uid, deleted_at: null } })
    if (!room) throw lib_error.room_not_found
    await ai_audit_append(vault, { room_id: room.room_id, room_uid: caller.room_uid, user_id: caller.user_id, agent: 'gate', action, metadata })
  })
}

function gate_sweep(state: gate_state, now: number) {
  for (const [query_id, pending] of state.pending) if (pending.expires_at <= now) state.pending.delete(query_id)
}

async function gate_run(warehouse: warehouse_client, compiled: gate_compiled, timeout_ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(gate_timeout), timeout_ms + 250)
  })
  try {
    return await Promise.race([warehouse.query(compiled.text, compiled.params, timeout_ms), timeout])
  } finally {
    clearTimeout(timer)
  }
}

function gate_is_timeout(error: unknown) {
  if (error === gate_timeout) return true
  const text = `${(error as { code?: string })?.code ?? ''} ${(error as { message?: string })?.message ?? ''}`
  return /57014|statement timeout|canceling statement/i.test(text)
}

export const service_gate = {
  authorized(header: string | undefined, state: gate_state) {
    const token = header?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim()
    return Boolean(token) && timingSafeEqual(gate_hash(token!), state.token_hash)
  },

  status(warehouse: warehouse_client | null) {
    return { configured: warehouse !== null }
  },

  async propose(
    body: Static<typeof dto_gate.propose.body>,
    database: database_client,
    warehouse: warehouse_client | null,
    state: gate_state,
    now = Date.now(),
  ): Promise<type_gate_proposal> {
    const refuse = async (refusal: gate_refusal, view_id: string | null, reason: string | null = null): Promise<type_gate_proposal> => {
      await gate_audit(database, body, 'gate.query.refused', { view_id, refusal, reason })
      return { accepted: false, query_id: null, view_id, grant_id: null, refusal, reason, expires_at: null }
    }
    if (body.tenant_id !== state.config.tenant_id) {
      await gate_audit(database, body, 'gate.query.refused', { refusal: 'tenant' }).catch(() => undefined)
      throw lib_error.forbidden
    }
    if (!warehouse) return await refuse('gate_unconfigured', null)
    const parsed = schema_azimuth_plan.safeParse(body.plan)
    const named = typeof (body.plan as { view_id?: unknown })?.view_id === 'string' ? String((body.plan as { view_id: string }).view_id).slice(0, 80) : null
    if (!parsed.success) return await refuse('not_sure', named, 'plan_invalid')
    const view = await service_azimuth_catalog.find_view(parsed.data.view_id, database)
    if (!view) return await refuse('no_view', parsed.data.view_id)
    const grant_id = await service_azimuth_catalog.find_grant(view, body.user_id, database)
    if (!grant_id) return await refuse('no_grant', view.view_id)
    const checked = gate_plan_check(parsed.data, view)
    if (!checked.ok) return await refuse('not_sure', view.view_id, 'plan_invalid')
    if (checked.plan.limit > state.config.row_cap) return await refuse('cap', view.view_id, String(state.config.row_cap))

    const fetch = checked.plan.order_by ? checked.plan.limit + 1 : state.config.row_cap + 1
    const compiled = service_gate_compile.compile(checked.plan, view, fetch)
    const query_id = `q_${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`
    const expires_at = now + state.config.query_ttl_ms
    gate_sweep(state, now)
    await gate_audit(database, body, 'gate.query.accepted', { query_id, view_id: view.view_id, grant_id, view_version: view.version })
    state.pending.set(query_id, { query_id, tenant_id: body.tenant_id, room_uid: body.room_uid, user_id: body.user_id, view, grant_id, plan: checked.plan, compiled, expires_at })
    return { accepted: true, query_id, view_id: view.view_id, grant_id, refusal: null, reason: null, expires_at: new Date(expires_at).toISOString() }
  },

  async execute(
    body: Static<typeof dto_gate.execute.body>,
    database: database_client,
    warehouse: warehouse_client | null,
    state: gate_state,
    now = Date.now(),
  ): Promise<type_gate_result> {
    const empty = { columns: [], rows: [], row_count: 0, truncated: false, masked_columns: [], duration_ms: 0 }
    if (body.tenant_id !== state.config.tenant_id) {
      await gate_audit(database, body, 'gate.query.refused', { query_id: body.query_id, refusal: 'tenant' }).catch(() => undefined)
      throw lib_error.forbidden
    }
    const pending = state.pending.get(body.query_id)
    state.pending.delete(body.query_id)
    if (!warehouse) {
      await gate_audit(database, body, 'gate.query.refused', { query_id: body.query_id, refusal: 'gate_unconfigured' })
      return { executed: false, query_id: body.query_id, view_id: pending?.view.view_id ?? null, grant_id: null, ...empty, refusal: 'gate_unconfigured', reason: null }
    }
    if (pending && (pending.room_uid !== body.room_uid || pending.user_id !== body.user_id || pending.tenant_id !== body.tenant_id)) {
      await gate_audit(database, body, 'gate.query.refused', { query_id: body.query_id, refusal: 'caller' })
      throw lib_error.forbidden
    }
    if (!pending || pending.expires_at <= now) {
      await gate_audit(database, body, 'gate.query.refused', { query_id: body.query_id, refusal: 'not_sure', reason: 'expired' })
      return { executed: false, query_id: body.query_id, view_id: pending?.view.view_id ?? null, grant_id: null, ...empty, refusal: 'not_sure', reason: 'expired' }
    }

    const { view, plan, grant_id } = pending
    const started = Date.now()
    let raw: Record<string, unknown>[]
    try {
      raw = await gate_run(warehouse, pending.compiled, state.config.timeout_ms)
    } catch (error) {
      const timed_out = gate_is_timeout(error)
      const reason = timed_out ? 'timeout' : 'source_error'
      const refusal = timed_out ? 'cap' : 'not_sure'
      const duration_ms = Date.now() - started
      console.error('Gate query failed', body.query_id, reason, error === gate_timeout ? 'TimeoutError' : ai_error_name(error))
      await gate_audit(database, body, 'gate.query.refused', { query_id: body.query_id, view_id: view.view_id, refusal, reason, duration_ms })
      return { executed: false, query_id: body.query_id, view_id: view.view_id, grant_id, ...empty, duration_ms, refusal, reason }
    }
    const duration_ms = Date.now() - started

    if (!plan.order_by && raw.length > state.config.row_cap) {
      await gate_audit(database, body, 'gate.query.refused', { query_id: body.query_id, view_id: view.view_id, refusal: 'cap', duration_ms })
      return { executed: false, query_id: body.query_id, view_id: view.view_id, grant_id, ...empty, duration_ms, refusal: 'cap', reason: String(state.config.row_cap) }
    }
    const truncated = Boolean(plan.order_by) && raw.length > plan.limit
    const kept = truncated ? raw.slice(0, plan.limit) : raw
    const columns = plan.columns.map((name) => view.columns.find((column) => column.name === name)!)
    const masked_columns = columns.filter((column) => column.masked).map((column) => column.name)
    const rows = kept.map((row) =>
      Object.fromEntries(
        columns.map((column) => {
          const cell = gate_cell(column, row[column.name])
          return [column.name, column.masked && cell !== null ? gate_pseudonym(state, column.name, cell) : cell]
        }),
      ),
    )
    await gate_audit(database, body, 'gate.query.executed', { query_id: body.query_id, view_id: view.view_id, grant_id, row_count: rows.length, truncated, duration_ms })
    return {
      executed: true,
      query_id: body.query_id,
      view_id: view.view_id,
      grant_id,
      columns: columns.map((column) => ({ name: column.name, type: column.type, unit: column.unit, masked: column.masked })),
      rows,
      row_count: rows.length,
      truncated,
      masked_columns,
      duration_ms,
      refusal: null,
      reason: null,
    }
  },
}
