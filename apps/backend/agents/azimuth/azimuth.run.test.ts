import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import type { RedisClient } from 'bun'
import { azimuth_test_marker, azimuth_test_token, create_azimuth_fixture, create_fake_model, fake_model_role } from '@db/test-azimuth.db'
import { create_test_redis } from '@db/test-vault.db'
import * as livekit from '@lib/livekit.lib'
import { lib_room_stream_active_key } from '@lib/room-stream.lib'
import { room_topic } from '@contracts/room'
import { ai_audit_verify } from '@ai/audit.ai'
import { ai_stream } from '@ai/stream.ai'
import { service_room_route } from '@module/main/participants/room-route.service'
import { create_gate_app } from '@module/main/gate/gate.app'
import { create_gate_state } from '@module/main/gate/gate.service'
import type { warehouse_client } from '@storage/warehouse.storage'
import { ai_workflow } from '@agents/workflow'
import { azimuth_run, create_azimuth_loop } from '@agents/azimuth/azimuth-loop.ai'
import { azimuth_catalog_forget } from '@agents/azimuth/catalog/catalog.ai'

let fixture: Awaited<ReturnType<typeof create_azimuth_fixture>>
let fake: ReturnType<typeof create_fake_model>
let planner_answer: unknown
let speaker_answer: unknown

const route_find = spyOn(service_room_route, 'find')
const broadcast = spyOn(livekit, 'lib_livekit_broadcast')
const redis = create_test_redis().redis as unknown as RedisClient
const plain = (text: string) => text.replace(/[  ]/g, ' ')

const sales_plan = {
  view_id: 'sales_by_city_quarter',
  columns: ['city', 'quarter', 'total_sales_mad'],
  filters: [
    { column: 'city', op: 'eq', value: ['Casablanca'] },
    { column: 'quarter', op: 'eq', value: ['2026-Q3'] },
  ],
  order_by: null,
  limit: 5,
  purpose: 'Q3 2026 sales of Casablanca, asked in a meeting',
  refusal: null,
  reason: null,
}

beforeAll(async () => {
  fixture = await create_azimuth_fixture()
  fake = create_fake_model((request) => {
    const value = fake_model_role(request) === 'planner' ? planner_answer : speaker_answer
    return typeof value === 'function' ? value() : value
  })
  route_find.mockImplementation(async () => fixture.vault)
  broadcast.mockResolvedValue(undefined)
})

afterAll(async () => {
  route_find.mockRestore()
  broadcast.mockRestore()
  fake.stop()
  await fixture.close()
})

beforeEach(() => {
  azimuth_catalog_forget()
  fake.requests.length = 0
  planner_answer = sales_plan
  speaker_answer = { text: 'Au T3, Casablanca a vendu {r0.total_sales_mad}.' }
})

const answer = async (question: string, options: { user_id?: number; language?: string; created_at?: Date; segment?: string | null; gate?: typeof fixture.gate_client } = {}) => {
  const query = await fixture.ask(question, options.user_id, options.language, options.created_at, options.segment ?? null)
  const outcome = await azimuth_run(fixture.room_uid, query.azimuth_query_uid, fixture.database, redis, {
    gate: options.gate ?? fixture.gate_client,
    model: fake.model,
    model_id: fake.model_id,
  })
  const saved = await fixture.vault.azimuthQuery.findFirstOrThrow({ where: { azimuth_query_uid: query.azimuth_query_uid } })
  return { query, outcome: outcome!, saved }
}

describe('Azimuth through ai_workflow', () => {
  test('a question comes back with the answer shape: figures filled by code, the source named, saved and audited', async () => {
    const { query, outcome, saved } = await answer('combien on a vendu à Casablanca au T3 ?')

    expect(outcome.reply).toMatchObject({
      question_id: query.azimuth_query_uid,
      view_id: 'sales_by_city_quarter',
      grant_id: fixture.grant_id,
      row_count: 1,
      masked_columns: [],
      span: 'none',
      refusal: null,
      view_title: 'Ventes par ville et trimestre',
      status: 'answered',
      outcome: 'answered',
    })
    expect(outcome.reply.query_id).toMatch(/^q_[0-9a-f]{16}$/)
    expect(plain(outcome.reply.answer)).toBe('Au T3, Casablanca a vendu 4 812 300 MAD. Source : Ventes par ville et trimestre · 1 ligne.')

    expect(saved).toMatchObject({ azimuth_query_status: 'answered', azimuth_query_view_id: 'sales_by_city_quarter', azimuth_query_grant_id: fixture.grant_id, azimuth_query_row_count: 1 })
    expect(saved.azimuth_query_gate_query_id).toBe(outcome.reply.query_id)
    expect((saved.azimuth_query_plan as { view_id: string }).view_id).toBe('sales_by_city_quarter')

    const usages = await fixture.vault.aiUsage.findMany({ where: { ai_usage_agent: 'azimuth' }, orderBy: { ai_usage_id: 'desc' }, take: 2 })
    expect(usages.map((usage) => [usage.ai_usage_profile, usage.ai_usage_outcome, usage.ai_usage_tokens_in, usage.user_id]).reverse()).toEqual([
      ['azimuth_planner', 'plan', 120, fixture.users.asker],
      ['azimuth_speaker', 'spoken', 120, fixture.users.asker],
    ])
    const audit = await fixture.vault.audit.findFirstOrThrow({ where: { audit_action: 'azimuth.answer' }, orderBy: { audit_id: 'desc' } })
    expect(audit.audit_metadata).toMatchObject({ agent: 'azimuth', azimuth_query_uid: query.azimuth_query_uid, outcome: 'answered', query_id: outcome.reply.query_id, row_count: 1 })
    const tools = await fixture.vault.audit.findMany({ where: { audit_action: 'ai.tool.call' } })
    expect(new Set(tools.map((row) => (row.audit_metadata as { tool: string }).tool))).toEqual(new Set(['catalog_list_views', 'catalog_describe_view']))
    expect((await ai_audit_verify(fixture.vault, fixture.room.room_id)).ok).toBe(true)
  })

  test('the planner sees only granted views, with enums, and never the warehouse names', async () => {
    await answer('combien on a vendu à Casablanca au T3 ?')
    const planner = fake.requests.find((request) => fake_model_role(request) === 'planner')!
    const schema = JSON.stringify(planner.response_format?.json_schema?.schema)
    expect(schema).toContain('"sales_by_city_quarter"')
    expect(schema).toContain('"Casablanca"')
    expect(schema).not.toContain('payroll_by_department')
    const sent = JSON.stringify(planner.messages)
    expect(sent).not.toContain('v_sales_by_city_quarter')
    expect(sent).not.toContain('payroll')
  })

  test('a figure the speaker typed is rejected and code writes the same figures', async () => {
    speaker_answer = { text: 'Casablanca a vendu 5 000 000 MAD au T3.' }
    const { outcome } = await answer('combien on a vendu à Casablanca au T3 ?')
    expect(outcome.reply.outcome).toBe('answered_template')
    expect(plain(outcome.reply.answer)).toBe(
      'Ventes par ville et trimestre : Casablanca, 2026-Q3, total_sales_mad 4 812 300 MAD. Source : Ventes par ville et trimestre · 1 ligne.',
    )
    expect(outcome.reply.answer).not.toContain('5 000 000')
  })

  test('a masked column comes back as a pseudonym, and the raw value is nowhere: answer, usage, audit, logs', async () => {
    planner_answer = { ...sales_plan, columns: ['city', 'top_client'], filters: [{ column: 'city', op: 'eq', value: ['Casablanca'] }] }
    speaker_answer = { text: 'Le premier client de Casablanca est {r0.top_client}.' }
    const logged = [spyOn(console, 'log'), spyOn(console, 'error'), spyOn(console, 'warn')]
    const { outcome } = await answer('quel est le premier client de Casablanca ?')
    expect(outcome.reply.masked_columns).toEqual(['top_client'])
    expect(outcome.reply.answer).toMatch(/top_client_[0-9a-f]{6}/)
    const everything = JSON.stringify([outcome, await fixture.vault.azimuthQuery.findMany(), await fixture.vault.aiUsage.findMany(), await fixture.vault.audit.findMany(), logged.map((spy) => spy.mock.calls)])
    logged.forEach((spy) => spy.mockRestore())
    expect(everything).not.toContain(azimuth_test_marker)
  })

  test('zero rows give a fixed sentence, not a zero', async () => {
    planner_answer = { ...sales_plan, filters: [{ column: 'city', op: 'eq', value: ['Tanger'] }, { column: 'quarter', op: 'eq', value: ['2025-Q1'] }] }
    const { outcome } = await answer('combien à Tanger au T1 2025 ?')
    expect(outcome.reply).toMatchObject({ outcome: 'no_rows', row_count: 0, refusal: null })
    expect(outcome.reply.answer).toBe('Aucune ligne ne correspond : city = Tanger, quarter = 2025-Q1. Source : Ventes par ville et trimestre · 0 lignes.')
  })
})

describe('Azimuth refusals', () => {
  test('with no warehouse configured, every question gets gate_unconfigured first, with no number and no model call', async () => {
    const app = create_gate_app({ database: fixture.database, warehouse: null, gate: fixture.gate })
    const unconfigured = { ...fixture.gate_client, fetch: (request: Request) => app.handle(request) }
    const { outcome, saved } = await answer('Azimuth, combien on a vendu à Casablanca au T3 ?', { gate: unconfigured })
    expect(outcome.reply).toMatchObject({ refusal: 'gate_unconfigured', status: 'answered', outcome: 'gate_unconfigured', view_id: null, query_id: null, row_count: 0 })
    expect(outcome.reply.answer).toBe("Azimuth n'est pas encore connecté aux données de l'entreprise. Je n'estime pas de chiffres à partir de la réunion.")
    expect(outcome.reply.answer).not.toMatch(/\d/)
    expect(saved.azimuth_query_refusal).toBe('gate_unconfigured')
    const nothing = await answer('how many clients do we have?', { user_id: fixture.users.outsider, language: 'en', gate: unconfigured })
    expect(nothing.outcome.reply.refusal).toBe('gate_unconfigured')
    expect(fake.requests).toHaveLength(0)
  })

  test('a gate timeout is a cap refusal with no figure', async () => {
    const error = spyOn(console, 'error').mockImplementation(() => undefined)
    const hanging: warehouse_client = { kind: 'postgres', query: () => new Promise(() => undefined), close: async () => undefined }
    const gate = create_gate_state({ tenant_id: process.env.MAWIID_TENANT_ID!, token: azimuth_test_token, timeout_ms: 30 })
    const app = create_gate_app({ database: fixture.database, warehouse: hanging, gate })
    const slow = { ...fixture.gate_client, fetch: (request: Request) => app.handle(request) }
    const { outcome } = await answer('combien on a vendu à Casablanca au T3 ?', { gate: slow })
    error.mockRestore()
    expect(outcome.reply).toMatchObject({ refusal: 'cap', outcome: 'cap_timeout', status: 'answered', row_count: 0 })
    expect(outcome.reply.answer).toBe('Cette requête prend trop de temps. Précisez la question, par exemple par city ou quarter.')
  })

  test('nothing granted, or a view the asker cannot read: a refusal with no model call', async () => {
    const outsider = await answer('combien de ventes au T3 ?', { user_id: fixture.users.outsider })
    expect(outsider.outcome.reply).toMatchObject({ refusal: 'no_grant', view_id: 'sales_by_city_quarter', grant_id: null, query_id: null })
    expect(outsider.outcome.reply.answer).toBe("Vous n'avez pas accès à « Ventes par ville et trimestre ». Demandez à votre administrateur.")
    const payroll = await answer('quelle est la masse salariale de la finance ?')
    expect(payroll.outcome.reply).toMatchObject({ refusal: 'no_grant', view_id: 'payroll_by_department', status: 'answered' })
    const nothing = await answer('how many clients do we have?', { user_id: fixture.users.outsider, language: 'en' })
    expect(nothing.outcome.reply).toMatchObject({ refusal: 'no_view', view_id: null })
    expect(nothing.outcome.reply.answer).toBe("No approved view answers this question. I don't estimate figures from the meeting.")
    expect(fake.requests).toHaveLength(0)
  })

  test('the planner refuses: no_view, or not_sure with what is missing', async () => {
    planner_answer = { ...sales_plan, view_id: null, columns: [], filters: [], refusal: 'not_sure', reason: 'la question ne dit pas quelle ville' }
    const unclear = await answer('combien on a vendu ?')
    expect(unclear.outcome.reply).toMatchObject({ refusal: 'not_sure', status: 'answered' })
    expect(unclear.outcome.reply.answer).toBe('Je ne suis pas sûr : la question ne dit pas quelle ville.')
    planner_answer = { ...sales_plan, view_id: null, columns: [], filters: [], refusal: 'no_view', reason: null }
    expect((await answer('combien de stock à Rabat ?')).outcome.reply.refusal).toBe('no_view')
  })

  test('a plan naming a city outside the catalog is refused by the schema', async () => {
    const error = spyOn(console, 'error').mockImplementation(() => undefined)
    planner_answer = { ...sales_plan, filters: [{ column: 'city', op: 'eq', value: ['Agadir'] }] }
    const { outcome } = await answer('combien à Agadir au T3 ?')
    error.mockRestore()
    expect(outcome.reply).toMatchObject({ refusal: 'not_sure', status: 'failed', outcome: 'model_invalid', query_id: null })
  })

  test('with the model down the answer is not_sure, never a number', async () => {
    const error = spyOn(console, 'error').mockImplementation(() => undefined)
    planner_answer = () => new Response('down', { status: 500 })
    const { outcome, saved } = await answer('combien on a vendu à Casablanca au T3 ?')
    error.mockRestore()
    expect(outcome.reply).toMatchObject({ refusal: 'not_sure', status: 'failed', outcome: 'model_error' })
    expect(outcome.reply.answer).not.toMatch(/\d/)
    expect(saved.azimuth_query_status).toBe('failed')
  })

  test('with the gate down the answer is not_sure', async () => {
    const error = spyOn(console, 'error').mockImplementation(() => undefined)
    const down = { ...fixture.gate_client, fetch: async () => new Response('unavailable', { status: 503 }) }
    const { outcome } = await answer('combien on a vendu à Casablanca au T3 ?', { gate: down })
    error.mockRestore()
    expect(outcome.reply).toMatchObject({ refusal: 'not_sure', status: 'failed', outcome: 'gate_error' })
  })

  test('a question past the 10 s deadline gets not_sure without a model call', async () => {
    const { outcome } = await answer('combien on a vendu à Casablanca au T3 ?', { created_at: new Date(Date.now() - 20_000) })
    expect(outcome.reply).toMatchObject({ refusal: 'not_sure', outcome: 'model_timeout', status: 'failed' })
    expect(fake.requests).toHaveLength(0)
  })
})

describe('Azimuth inputs', () => {
  test('Darija: the planner gets the saved French translation of the phrase, the original stays saved', async () => {
    const phrase = await fixture.vault.transcript.create({
      data: { room_id: fixture.room.room_id, user_id: fixture.users.asker, transcript_segment_id: 'SG_AZ_1', transcript_language: 'ar-MA', transcript_text: 'أزيموت شحال بعنا فكازا ف الربع الثالث؟', transcript_started_ms: 0, transcript_ended_ms: 900 },
    })
    await fixture.vault.translation.create({ data: { transcript_id: phrase.transcript_id, translation_language: 'fr', translation_text: 'Azimuth, combien avons-nous vendu à Casablanca au troisième trimestre ?' } })
    speaker_answer = { text: 'باعت الدار البيضاء {r0.total_sales_mad} في الربع الثالث.' }
    const { outcome, saved } = await answer('شحال بعنا فكازا ف الربع الثالث؟', { language: 'ar', segment: 'SG_AZ_1' })
    const planner = fake.requests.find((request) => fake_model_role(request) === 'planner')!
    expect(JSON.stringify(planner.messages)).toContain('combien avons-nous vendu à Casablanca au troisième trimestre')
    expect(saved.azimuth_query_question).toBe('شحال بعنا فكازا ف الربع الثالث؟')
    expect(outcome.reply.answer).toContain('المصدر: المبيعات حسب المدينة والربع · 1 صف.')
  })

  test('the workflow refuses empty values and another tenant, and answers not_sure without the loop', async () => {
    const status = async (input: Record<string, unknown>) => {
      try {
        return (await ai_workflow.run(input as never)).status
      } catch {
        return 'thrown'
      }
    }
    expect(['error', 'thrown']).toContain(await status({ tenant_id: '', meeting_id: '', text: '' }))
    expect(['error', 'thrown']).toContain(await status({ tenant_id: 'other-tenant', meeting_id: fixture.room_uid, text: 'Azimuth, combien ?' }))
    const alone = await ai_workflow.run({
      tenant_id: process.env.MAWIID_TENANT_ID!,
      meeting_id: fixture.room_uid,
      user_id: null,
      text: 'Azimut, combien de ventes au T3 ?',
      addressed: null,
      request_uid: null,
    })
    expect(alone.result).toMatchObject({ agent: 'azimuth', reason: 'name', model: 'none', azimuth: { refusal: 'not_sure', outcome: 'unavailable' } })
    expect(fake.requests).toHaveLength(0)
  })
})

describe('create_azimuth_loop', () => {
  test('reads azimuth.question, answers through the workflow and sends the answer to the asker only', async () => {
    const query = await fixture.ask('combien on a vendu à Casablanca au T3 ?')
    const fake_redis = create_test_redis()
    await fake_redis.redis.send('SADD', [lib_room_stream_active_key, fixture.room_uid])
    const ensure_group = spyOn(ai_stream, 'ensure_group').mockResolvedValue(undefined)
    const read = spyOn(ai_stream, 'read').mockResolvedValueOnce([
      { id: '1-0', type: 'transcript.segment', data: {} },
      { id: '2-0', type: 'azimuth.question', data: { room_uid: fixture.room_uid, azimuth_query_uid: query.azimuth_query_uid, user_id: fixture.users.asker } },
    ])
    const ack = spyOn(ai_stream, 'ack').mockResolvedValue(undefined)
    broadcast.mockClear()
    const loop = create_azimuth_loop(fixture.database, fake_redis.redis as unknown as RedisClient, { consumer: 'test', gate: fixture.gate_client, model: fake.model, model_id: fake.model_id })

    expect(await loop.tick()).toBe(1)

    expect(ack).toHaveBeenCalledWith(expect.anything(), fixture.room_uid, 'azimuth', ['1-0', '2-0'])
    expect(broadcast).toHaveBeenCalledTimes(1)
    const [room_uid, topic, event, identities] = broadcast.mock.calls[0]!
    expect([room_uid, topic, identities]).toEqual([fixture.room_uid, room_topic.azimuth, [livekit.lib_livekit_identity(fixture.users.asker)]])
    expect(event).toMatchObject({ type: 'azimuth.answer', azimuth_query_uid: query.azimuth_query_uid, status: 'answered', view_id: 'sales_by_city_quarter', view_title: 'Ventes par ville et trimestre', row_count: 1, refusal: null })
    expect(event).not.toHaveProperty('outcome')
    ;[ensure_group, read, ack].forEach((spy) => spy.mockRestore())
  })

  test('an answered question is not answered twice', async () => {
    const query = await fixture.ask('combien on a vendu à Casablanca au T3 ?')
    const first = await azimuth_run(fixture.room_uid, query.azimuth_query_uid, fixture.database, redis, { gate: fixture.gate_client, model: fake.model, model_id: fake.model_id })
    const second = await azimuth_run(fixture.room_uid, query.azimuth_query_uid, fixture.database, redis, { gate: fixture.gate_client, model: fake.model, model_id: fake.model_id })
    expect(first?.reply.status).toBe('answered')
    expect(second).toBeNull()
  })
})

