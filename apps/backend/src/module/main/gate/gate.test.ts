import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { azimuth_test_marker, azimuth_test_token, create_azimuth_fixture } from '@db/test-azimuth.db'
import { lib_error } from '@lib/error.lib'
import { ai_audit_verify } from '@ai/audit.ai'
import { service_room_route } from '@module/main/participants/room-route.service'
import { service_azimuth_catalog } from '@module/main/azimuth/azimuth-catalog.service'
import { service_gate_compile } from '@module/main/gate/gate-compile.service'
import { create_gate_app } from '@module/main/gate/gate.app'
import { create_gate_state, service_gate } from '@module/main/gate/gate.service'
import type { warehouse_client } from '@storage/warehouse.storage'

let fixture: Awaited<ReturnType<typeof create_azimuth_fixture>>
const route_find = spyOn(service_room_route, 'find')

beforeAll(async () => {
  fixture = await create_azimuth_fixture()
  route_find.mockImplementation(async () => fixture.vault)
})

afterAll(async () => {
  route_find.mockRestore()
  await fixture.close()
})

const plan = (change: Record<string, unknown> = {}) => ({
  view_id: 'sales_by_city_quarter',
  columns: ['city', 'quarter', 'total_sales_mad'],
  filters: [
    { column: 'city', op: 'eq', value: 'Casablanca' },
    { column: 'quarter', op: 'eq', value: ['2026-Q3'] },
  ],
  order_by: null,
  limit: 5,
  purpose: 'Q3 2026 sales of Casablanca, asked in a meeting',
  ...change,
})

const caller = () => ({ tenant_id: process.env.MAWIID_TENANT_ID!, room_uid: fixture.room_uid, user_id: fixture.users.asker })
const propose = (body: Record<string, unknown> = {}, gate = fixture.gate, warehouse: warehouse_client | null = fixture.warehouse) =>
  service_gate.propose({ ...caller(), plan: plan(), ...body } as Parameters<typeof service_gate.propose>[0], fixture.database, warehouse, gate)
const execute = (query_id: string, body: Record<string, unknown> = {}, gate = fixture.gate, warehouse: warehouse_client | null = fixture.warehouse) =>
  service_gate.execute({ ...caller(), query_id, ...body } as Parameters<typeof service_gate.execute>[0], fixture.database, warehouse, gate)

describe('gate compiler', () => {
  test('only a SELECT on catalog names, values as bound parameters, always a LIMIT', async () => {
    const view = (await service_azimuth_catalog.find_view('sales_by_city_quarter', fixture.database))!
    const compiled = service_gate_compile.compile(
      {
        view_id: view.view_id,
        columns: ['city', 'total_sales_mad'],
        filters: [
          { column: 'city', op: 'in', value: ['Casablanca', 'Rabat'] },
          { column: 'quarter', op: 'gte', value: ['2026-Q1'] },
          { column: 'quarter', op: 'lte', value: ['2026-Q3'] },
          { column: 'total_sales_mad', op: 'gte', value: [1000000] },
        ],
        order_by: { column: 'total_sales_mad', direction: 'desc' },
        limit: 3,
        purpose: 'top cities',
      },
      view,
      4,
    )
    expect(compiled.text).toBe(
      'SELECT "city", "total_sales_mad" FROM "main"."v_sales_by_city_quarter" WHERE "city" IN ($1, $2) AND "quarter" >= $3 AND "quarter" <= $4 AND "total_sales_mad" >= $5 ORDER BY "total_sales_mad" DESC LIMIT 4',
    )
    expect(compiled.params).toEqual(['Casablanca', 'Rabat', '2026-Q1', '2026-Q3', 1000000])
  })

  test('an injection in a value never reaches the SQL text', async () => {
    const view = (await service_azimuth_catalog.find_view('sales_by_city_quarter', fixture.database))!
    const compiled = service_gate_compile.compile(
      { view_id: view.view_id, columns: ['city'], filters: [{ column: 'city', op: 'eq', value: ["Casablanca'; DROP TABLE x;--"] }], order_by: null, limit: 1, purpose: 'test' },
      view,
      2,
    )
    expect(compiled.text).not.toContain('DROP')
    expect(compiled.params).toEqual(["Casablanca'; DROP TABLE x;--"])
    expect(() => service_gate_compile.compile({ ...plan(), filters: [], columns: ['city"; --'] } as never, view, 2)).toThrow()
  })
})

describe('gate propose', () => {
  test('a valid plan gets a single-use query_id and the grant', async () => {
    const proposal = await propose()
    expect(proposal).toMatchObject({ accepted: true, view_id: 'sales_by_city_quarter', grant_id: fixture.grant_id, refusal: null })
    expect(proposal.query_id).toMatch(/^q_[0-9a-f]{16}$/)
  })

  test('every refusal, in the order of the checks', async () => {
    expect(await propose({ plan: { view_id: 'sales_by_city_quarter' } })).toMatchObject({ accepted: false, refusal: 'not_sure', reason: 'plan_invalid' })
    expect(await propose({ plan: plan({ view_id: 'unknown_view' }) })).toMatchObject({ refusal: 'no_view' })
    expect(await propose({ plan: plan({ view_id: 'sales_draft' }) })).toMatchObject({ refusal: 'no_view' })
    expect(await propose({ plan: plan({ view_id: 'payroll_by_department', columns: ['department'], filters: [] }) })).toMatchObject({ refusal: 'no_grant', grant_id: null })
    expect(await propose({ plan: plan({ filters: [{ column: 'top_client', op: 'eq', value: 'x' }] }) })).toMatchObject({ refusal: 'not_sure', reason: 'plan_invalid' })
    expect(await propose({ plan: plan({ filters: [{ column: 'city', op: 'gt', value: 'Casablanca' }] }) })).toMatchObject({ refusal: 'not_sure', reason: 'plan_invalid' })
    expect(await propose({ plan: plan({ filters: [{ column: 'city', op: 'eq', value: 'Agadir' }] }) })).toMatchObject({ refusal: 'not_sure', reason: 'plan_invalid' })
    expect(await propose({ plan: plan({ filters: [{ column: 'city', op: 'eq', value: "Casablanca'; DROP TABLE x;--" }] }) })).toMatchObject({ refusal: 'not_sure' })
    expect(await propose({ plan: plan({ order_by: { column: 'top_client', direction: 'asc' } }) })).toMatchObject({ refusal: 'not_sure' })
    expect(await propose({ plan: plan({ columns: ['city', 'salary'] }) })).toMatchObject({ refusal: 'not_sure' })
    expect(await propose({ plan: plan({ filters: [{ column: 'quarter', op: 'gte', value: ['2026-Q1', '2026-Q3'] }] }) })).toMatchObject({ refusal: 'not_sure' })
    expect(await propose({ plan: plan({ limit: 51 }) })).toMatchObject({ refusal: 'cap', reason: '50' })
  })

  test('only eq, in, gte and lte reach the warehouse', async () => {
    for (const filter of [
      { column: 'city', op: 'ne', value: 'Casablanca' },
      { column: 'quarter', op: 'gt', value: '2026-Q1' },
      { column: 'quarter', op: 'lt', value: '2026-Q3' },
      { column: 'quarter', op: 'between', value: ['2026-Q1', '2026-Q3'] },
    ])
      expect(await propose({ plan: plan({ filters: [filter] }) })).toMatchObject({ accepted: false, refusal: 'not_sure', reason: 'plan_invalid' })
  })

  test('the cap is 50 rows and the timeout 3 s by default, and settings can only lower them', () => {
    const base = { tenant_id: process.env.MAWIID_TENANT_ID!, token: azimuth_test_token }
    expect(create_gate_state(base).config).toMatchObject({ row_cap: 50, timeout_ms: 3_000 })
    expect(create_gate_state({ ...base, row_cap: 500, timeout_ms: 60_000 }).config).toMatchObject({ row_cap: 50, timeout_ms: 3_000 })
    expect(create_gate_state({ ...base, row_cap: 10, timeout_ms: 1_000 }).config).toMatchObject({ row_cap: 10, timeout_ms: 1_000 })
  })

  test('the gate reads the grants itself: another organization or another department gets no_grant', async () => {
    expect(await propose({ user_id: fixture.users.outsider })).toMatchObject({ refusal: 'no_grant' })
    expect(await propose({ user_id: fixture.users.other })).toMatchObject({ refusal: 'no_grant' })
  })

  test('another tenant is a hard stop', async () => {
    await expect(propose({ tenant_id: 'other-tenant' })).rejects.toBe(lib_error.forbidden)
  })

  test('values are matched to the catalog spelling and quarters to YYYY-Qn', async () => {
    const proposal = await propose({ plan: plan({ filters: [{ column: 'city', op: 'eq', value: 'casablanca' }, { column: 'quarter', op: 'eq', value: 'T3 2026' }] }) })
    const result = await execute(proposal.query_id!)
    expect(result.rows).toEqual([{ city: 'Casablanca', quarter: '2026-Q3', total_sales_mad: 4812300 }])
  })
})

describe('gate execute', () => {
  test('returns the rows, masks the masked column with a stable pseudonym, and never returns the raw value', async () => {
    const proposal = await propose({ plan: plan({ columns: ['city', 'quarter', 'top_client'], filters: [{ column: 'quarter', op: 'eq', value: '2026-Q3' }], limit: 10 }) })
    const result = await execute(proposal.query_id!)
    expect(result).toMatchObject({ executed: true, row_count: 4, truncated: false, masked_columns: ['top_client'], grant_id: fixture.grant_id })
    const clients = result.rows.map((row) => String(row.top_client))
    expect(clients.every((client) => /^top_client_[0-9a-f]{6}$/.test(client))).toBe(true)
    expect(JSON.stringify(result)).not.toContain(azimuth_test_marker)
    const again = await execute((await propose({ plan: plan({ columns: ['city', 'top_client'], filters: [{ column: 'city', op: 'eq', value: 'Casablanca' }], limit: 10 }) })).query_id!)
    expect(again.rows.find((row) => row.city === 'Casablanca' && row.top_client === clients[0])).toBeDefined()
  })

  test('a query_id works once and expires after 60 s', async () => {
    const first = await propose()
    expect((await execute(first.query_id!)).executed).toBe(true)
    expect(await execute(first.query_id!)).toMatchObject({ executed: false, refusal: 'not_sure', reason: 'expired' })
    const late = await propose()
    expect(await service_gate.execute({ ...caller(), query_id: late.query_id! }, fixture.database, fixture.warehouse, fixture.gate, Date.now() + 61_000)).toMatchObject({
      executed: false,
      reason: 'expired',
    })
  })

  test('only the caller that proposed can run it', async () => {
    const proposal = await propose()
    await expect(execute(proposal.query_id!, { user_id: fixture.users.other })).rejects.toBe(lib_error.forbidden)
  })

  test('without order_by, more rows than the cap is a cap refusal with no rows', async () => {
    const gate = create_gate_state({ tenant_id: process.env.MAWIID_TENANT_ID!, token: azimuth_test_token, row_cap: 3 })
    const proposal = await propose({ plan: plan({ filters: [{ column: 'quarter', op: 'eq', value: '2026-Q3' }], limit: 2 }) }, gate)
    expect(await execute(proposal.query_id!, {}, gate)).toMatchObject({ executed: false, refusal: 'cap', reason: '3', rows: [] })
  })

  test('with order_by, more rows than the limit is a top-N, marked truncated', async () => {
    const proposal = await propose({
      plan: plan({ columns: ['city', 'total_sales_mad'], filters: [{ column: 'quarter', op: 'eq', value: '2026-Q3' }], order_by: { column: 'total_sales_mad', direction: 'desc' }, limit: 2 }),
    })
    expect(await execute(proposal.query_id!)).toMatchObject({
      executed: true,
      truncated: true,
      row_count: 2,
      rows: [
        { city: 'Casablanca', total_sales_mad: 4812300 },
        { city: 'Rabat', total_sales_mad: 2150000 },
      ],
    })
  })

  test('a source that does not answer in time is a cap refusal (timeout); an error gives not_sure source_error', async () => {
    const gate = create_gate_state({ tenant_id: process.env.MAWIID_TENANT_ID!, token: azimuth_test_token, timeout_ms: 30 })
    const hanging: warehouse_client = { kind: 'postgres', query: () => new Promise(() => undefined), close: async () => undefined }
    const failing: warehouse_client = { kind: 'postgres', query: async () => Promise.reject(Object.assign(new Error('relation does not exist'), { name: 'PostgresError' })), close: async () => undefined }
    const error = spyOn(console, 'error').mockImplementation(() => undefined)
    expect(await execute((await propose({}, gate)).query_id!, {}, gate, hanging)).toMatchObject({ executed: false, refusal: 'cap', reason: 'timeout', rows: [] })
    expect(await execute((await propose({}, gate)).query_id!, {}, gate, failing)).toMatchObject({ executed: false, refusal: 'not_sure', reason: 'source_error' })
    expect(JSON.stringify(error.mock.calls)).not.toContain('relation does not exist')
    error.mockRestore()
  })

  test('the warehouse connection refuses writes', async () => {
    await expect(fixture.warehouse.query("INSERT INTO v_sales_by_city_quarter VALUES ('X', '2026-Q1', 1, 1, 'x')", [], 1000)).rejects.toThrow()
  })
})

describe('gate without a warehouse', () => {
  test('says it is not configured, and refuses every plan with gate_unconfigured', async () => {
    expect(service_gate.status(null)).toEqual({ configured: false })
    expect(service_gate.status(fixture.warehouse)).toEqual({ configured: true })
    expect(await propose({}, fixture.gate, null)).toMatchObject({ accepted: false, query_id: null, refusal: 'gate_unconfigured', reason: null })
    const accepted = await propose()
    expect(await execute(accepted.query_id!, {}, fixture.gate, null)).toMatchObject({ executed: false, refusal: 'gate_unconfigured', rows: [], row_count: 0 })
  })

  test('GET /gate/status needs the agents token', async () => {
    const app = create_gate_app({ database: fixture.database, warehouse: null, gate: fixture.gate })
    const call = (authorization?: string) => app.handle(new Request('http://gate.test/gate/status', { headers: authorization ? { authorization } : {} }))
    expect((await call()).status).toBe(401)
    const answered = await call(`Bearer ${azimuth_test_token}`)
    expect(answered.status).toBe(200)
    expect(await answered.json()).toEqual({ data: { configured: false } })
  })
})

describe('gate service', () => {
  test('refuses a call without the agents token', async () => {
    const call = (authorization?: string) =>
      fixture.app.handle(
        new Request('http://gate.test/gate/propose', {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...(authorization ? { authorization } : {}) },
          body: JSON.stringify({ ...caller(), plan: plan() }),
        }),
      )
    expect((await call()).status).toBe(401)
    expect((await call('Bearer wrong-token')).status).toBe(401)
    const accepted = await call(`Bearer ${azimuth_test_token}`)
    expect(accepted.status).toBe(200)
    expect(((await accepted.json()) as { data: { accepted: boolean } }).data.accepted).toBe(true)
  })

  test('decisions are in the room audit chain as agent gate, with ids only, and the chain verifies', async () => {
    const rows = await fixture.vault.audit.findMany({ where: { room_id: fixture.room.room_id, audit_action: { startsWith: 'gate.query.' } } })
    expect(rows.length).toBeGreaterThan(5)
    expect(new Set(rows.map((row) => row.audit_action))).toEqual(new Set(['gate.query.accepted', 'gate.query.refused', 'gate.query.executed']))
    expect(rows.every((row) => (row.audit_metadata as { agent?: string }).agent === 'gate')).toBe(true)
    const text = JSON.stringify(rows)
    expect(text).not.toContain(azimuth_test_marker)
    expect(text).not.toContain('Casablanca')
    expect((await ai_audit_verify(fixture.vault, fixture.room.room_id)).ok).toBe(true)
  })
})
