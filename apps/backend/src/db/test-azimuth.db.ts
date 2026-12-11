import '@db/test-vault.db'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Database } from 'bun:sqlite'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import type { create_database_client } from '@db/client.db'
import { create_test_main_db, create_test_vault } from '@db/test-vault.db'
import { create_warehouse_client } from '@storage/warehouse.storage'
import { service_azimuth_catalog } from '@module/main/azimuth/azimuth-catalog.service'
import { create_gate_app } from '@module/main/gate/gate.app'
import { create_gate_state } from '@module/main/gate/gate.service'
import type { azimuth_gate } from '@agents/azimuth/gate/gate-client.ai'

export const azimuth_test_token = 'test-gate-token-0123456789abcdef0123456789'
export const azimuth_test_marker = 'MARKER_CLIENT_8841'

const sales_rows: [string, string, number, number, string][] = [
  ['Casablanca', '2026-Q3', 4812300, 812, azimuth_test_marker],
  ['Rabat', '2026-Q3', 2150000, 405, 'Rif Market'],
  ['Tanger', '2026-Q3', 1980450.5, 377, 'Atlas Foods'],
  ['Marrakech', '2026-Q3', 1200000, 260, 'Kasbah Retail'],
  ['Casablanca', '2026-Q2', 4500000, 790, 'Atlas Foods'],
  ['Rabat', '2026-Q2', 2000000, 380, 'Rif Market'],
]

export const azimuth_test_sales_view = {
  view_id: 'sales_by_city_quarter',
  title: { en: 'Sales by city and quarter', fr: 'Ventes par ville et trimestre', ar: 'المبيعات حسب المدينة والربع' },
  description: 'Sales in MAD for each city and quarter',
  grain: 'one row per city and quarter',
  terms: ['sales', 'ventes', "chiffre d'affaires", 'المبيعات'],
  source: 'main.v_sales_by_city_quarter',
  columns: [
    { name: 'city', type: 'text' as const, filterable: true, values: ['Casablanca', 'Rabat', 'Tanger', 'Marrakech'] },
    { name: 'quarter', type: 'quarter' as const, filterable: true },
    { name: 'total_sales_mad', type: 'money' as const, unit: 'MAD' },
    { name: 'orders', type: 'number' as const },
    { name: 'top_client', type: 'text' as const, masked: true },
  ],
}

export const azimuth_test_payroll_view = {
  view_id: 'payroll_by_department',
  title: { en: 'Payroll by department', fr: 'Masse salariale par département' },
  description: 'Monthly payroll in MAD for each department',
  grain: 'one row per department',
  terms: ['payroll', 'salaires', 'masse salariale', 'الأجور'],
  source: 'v_payroll_by_department',
  columns: [
    { name: 'department', type: 'text' as const, filterable: true },
    { name: 'total_salary_mad', type: 'money' as const, unit: 'MAD' },
  ],
}

export type fake_model_request = {
  model: string
  messages: { role: string; content: string }[]
  response_format?: { type: string; json_schema?: { schema?: Record<string, unknown> } }
}

export function create_fake_model(respond: (request: fake_model_request) => unknown) {
  const requests: fake_model_request[] = []
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const body = (await request.json()) as fake_model_request
      requests.push(body)
      const answer = await respond(body)
      if (answer instanceof Response) return answer
      return Response.json({
        id: 'fake',
        object: 'chat.completion',
        created: 0,
        model: body.model,
        choices: [{ index: 0, message: { role: 'assistant', content: typeof answer === 'string' ? answer : JSON.stringify(answer) }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 120, completion_tokens: 30, total_tokens: 150 },
      })
    },
  })
  const provider = createOpenAICompatible({ name: 'fake', baseURL: `http://127.0.0.1:${server.port}/v1`, apiKey: 'fake', supportsStructuredOutputs: true })
  return { model: provider('qwen3-30b-a3b'), model_id: 'qwen3-30b-a3b', requests, stop: () => server.stop(true) }
}

export function fake_model_role(request: fake_model_request) {
  const system = request.messages.find((message) => message.role === 'system')?.content ?? ''
  return system.includes('into one plan') ? ('planner' as const) : ('speaker' as const)
}

export async function create_azimuth_fixture(options: { row_cap?: number; timeout_ms?: number; query_ttl_ms?: number } = {}) {
  const main = await create_test_main_db()
  const tenant = await create_test_vault()
  const directory = await mkdtemp(join(tmpdir(), 'mawiid-warehouse-'))
  const file = join(directory, 'warehouse.db')
  const setup = new Database(file)
  setup.run('CREATE TABLE v_sales_by_city_quarter (city TEXT, quarter TEXT, total_sales_mad REAL, orders INTEGER, top_client TEXT)')
  const insert = setup.prepare('INSERT INTO v_sales_by_city_quarter VALUES (?, ?, ?, ?, ?)')
  for (const row of sales_rows) insert.run(...row)
  setup.run('CREATE TABLE v_payroll_by_department (department TEXT, total_salary_mad REAL)')
  setup.run("INSERT INTO v_payroll_by_department VALUES ('Finance', 812000)")
  setup.close()
  const warehouse = create_warehouse_client(`sqlite://${file}`)
  const database = { main_db: main.main_db, vault_db: () => tenant.vault, close: async () => undefined } as unknown as ReturnType<typeof create_database_client>

  const organization = await main.main_db.organization.create({ data: { organization_name: 'Demo' } })
  const elsewhere = await main.main_db.organization.create({ data: { organization_name: 'Elsewhere' } })
  const finance = await main.main_db.department.create({ data: { organization_id: organization.organization_id, department_name: 'Finance' } })
  const hr = await main.main_db.department.create({ data: { organization_id: organization.organization_id, department_name: 'HR' } })
  const outside = await main.main_db.department.create({ data: { organization_id: elsewhere.organization_id, department_name: 'Sales' } })
  const asker = await main.main_db.user.create({ data: { user_first_name: 'Salma', user_last_name: 'Idrissi', user_language: 'fr' } })
  const other = await main.main_db.user.create({ data: { user_first_name: 'Karim', user_last_name: 'Benali' } })
  const outsider = await main.main_db.user.create({ data: { user_first_name: 'Nadia', user_last_name: 'Alami' } })
  await main.main_db.member.create({ data: { user_id: asker.user_id, department_id: finance.department_id } })
  await main.main_db.member.create({ data: { user_id: other.user_id, department_id: hr.department_id } })
  await main.main_db.member.create({ data: { user_id: outsider.user_id, department_id: outside.department_id } })

  const approved = { organization_id: organization.organization_id, status: 'approved' as const, approved_by: asker.user_id }
  const sales = await service_azimuth_catalog.create_view({ ...azimuth_test_sales_view, ...approved }, database)
  const payroll = await service_azimuth_catalog.create_view({ ...azimuth_test_payroll_view, ...approved }, database)
  await service_azimuth_catalog.create_view({ ...azimuth_test_sales_view, view_id: 'sales_draft', ...approved, status: 'draft' }, database)
  const grant = await service_azimuth_catalog.create_grant({ azimuth_view_id: sales.azimuth_view_id, subject_type: 'department', subject_id: finance.department_id, granted_by: null }, database)
  await service_azimuth_catalog.create_grant({ azimuth_view_id: payroll.azimuth_view_id, subject_type: 'department', subject_id: hr.department_id, granted_by: null }, database)
  await service_azimuth_catalog.create_grant({ azimuth_view_id: sales.azimuth_view_id, subject_type: 'department', subject_id: outside.department_id, granted_by: null }, database)

  const room_uid = crypto.randomUUID()
  const room = await tenant.vault.room.create({
    data: { room_uid, room_title: 'Azimuth', room_type: 'group', room_status: 'live', room_visibility: 'private', room_max_participants: 10, user_id: asker.user_id, room_started_at: new Date() },
  })
  for (const user of [asker, other, outsider])
    await tenant.vault.roomMember.create({ data: { room_id: room.room_id, user_id: user.user_id, room_member_role: user === asker ? 'host' : 'member', room_member_status: 'active' } })

  const gate = create_gate_state({ tenant_id: process.env.MAWIID_TENANT_ID!, token: azimuth_test_token, ...options })
  const app = create_gate_app({ database, warehouse, gate })
  const gate_client: azimuth_gate = { url: 'http://gate.test', token: azimuth_test_token, fetch: (request) => app.handle(request) }

  return {
    main_db: main.main_db,
    vault: tenant.vault,
    database,
    warehouse,
    gate,
    app,
    gate_client,
    room,
    room_uid,
    users: { asker: asker.user_id, other: other.user_id, outsider: outsider.user_id },
    grant_id: grant.azimuth_grant_uid,
    async ask(question: string, user_id = asker.user_id, language = 'fr', created_at = new Date(), transcript_segment_id: string | null = null) {
      return await tenant.vault.azimuthQuery.create({
        data: {
          azimuth_query_uid: crypto.randomUUID(),
          room_id: room.room_id,
          tenant_id: process.env.MAWIID_TENANT_ID!,
          user_id,
          transcript_segment_id,
          azimuth_query_question: question,
          azimuth_query_language: language,
          created_at,
        },
      })
    },
    async close() {
      await warehouse.close()
      await main.close()
      await tenant.close()
      await rm(directory, { recursive: true, force: true })
    },
  }
}
