import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import type { RedisClient } from 'bun'
import type { create_database_client } from '@db/client.db'
import type { Room } from '@db/generated/tenant/client.ts'
import { create_test_redis, create_test_vault } from '@db/test-vault.db'
import * as livekit from '@lib/livekit.lib'
import { lib_error } from '@lib/error.lib'
import { lib_room_stream_active_key, lib_room_stream_key } from '@lib/room-stream.lib'
import { room_stream_event, room_topic } from '@contracts/room'
import { service_room_route } from '@module/main/participants/room-route.service'
import { service_room } from '@module/main/participants/room.service'
import { service_adel } from '@module/tenant/adel/adel.service'
import { ai_audit_verify } from '@ai/audit.ai'
import { adel_statement, schema_adel_flag } from '@agents/constant/types'
import { adel_pack_selection, type adel_pack_loaded } from '@agents/adel/pack/pack.ai'
import { adel_question_run, adel_room_run } from '@agents/adel/adel.run.ai'
import { adel_deliver, create_adel_loop } from '@agents/adel/adel-loop.ai'
import { adel_watch_span, agent_adel_answer } from '@agents/adel'
import { adel_answer, adel_answer_fixed_line } from '@agents/adel/adel.answer.ai'

// A fake OpenAI-compatible server stands in for Qwen3 (vLLM), as in the Anis tests: the
// Explainer goes through the real registry, HTTP call and schema parsing.
type fake_request = { model: string; messages: { role: string; content?: unknown }[]; response_format?: { type: string } }
const requests: fake_request[] = []
let answer: Record<string, unknown> | string = {}
const fake_key = 'test-key'
let server: ReturnType<typeof Bun.serve>

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    async fetch(request) {
      if (request.headers.get('authorization') !== `Bearer ${fake_key}`) return new Response('no', { status: 401 })
      const body = (await request.json()) as fake_request
      requests.push(body)
      return Response.json({
        id: 'x',
        object: 'chat.completion',
        created: 0,
        model: body.model,
        choices: [{ index: 0, message: { role: 'assistant', content: typeof answer === 'string' ? answer : JSON.stringify(answer) }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 90, completion_tokens: 25, total_tokens: 115 },
      })
    },
  })
  process.env.LOCAL_LLM_BASE_URL = `http://127.0.0.1:${server.port}/v1`
  process.env.LOCAL_LLM_BASE_API_KEY = fake_key
  process.env.LOCAL_LLM_MODEL = 'qwen3-30b-a3b'
})

const route_find = spyOn(service_room_route, 'find')
const broadcast = spyOn(livekit, 'lib_livekit_broadcast')
afterAll(() => {
  server.stop(true)
  route_find.mockRestore()
  broadcast.mockRestore()
})

const room_uid = '00000000-0000-4000-8000-000000000011'
// The main database only gives the participants' names (masked before the model).
const database = {
  main_db: { user: { findMany: async () => [{ user_first_name: 'Karim', user_last_name: 'Benali' }] } },
} as unknown as ReturnType<typeof create_database_client>
let fixture: Awaited<ReturnType<typeof create_test_vault>>
let room: Room
let redis: ReturnType<typeof create_test_redis>
let packs: adel_pack_loaded[]

// A pack on the built-in detectors, to test the pipeline on values (card, IBAN, secret...). The
// shipped pilot packs (book §12) use their own words: see 'the pilot packs' below.
const base = { terms: [] as string[], participant_visible: false as const }
const test_pack: adel_pack_loaded = {
  name: 'gdpr',
  signature: 'unsigned_dev',
  pack_id: 'pack.gdpr',
  pack_version: '0.0.0-test',
  forbids_sentiment: true,
  clauses: [
    { ...base, clause_id: 'gdpr.art9.health', detectors: ['health_terms_fr', 'health_terms_en', 'health_terms_ar'], severity: 'watch', host_line: 'This pack flags health information.' },
    { ...base, clause_id: 'gdpr.art32.security', detectors: ['card', 'iban', 'secret', 'payment_terms_en'], severity: 'high', host_line: 'This pack flags a payment or secret value.' },
    { ...base, clause_id: 'gdpr.art5.contact', detectors: ['email', 'phone'], severity: 'info', host_line: 'This pack flags contact details.' },
    {
      ...base,
      clause_id: 'gdpr.art33.breach',
      detectors: ['security_incident_fr', 'security_incident_en', 'security_incident_ar'],
      severity: 'high',
      host_line: 'This pack flags a possible personal data breach.',
    },
  ],
}

let counter = 0
async function say(text: string, language = 'en-US', user_id = 2) {
  counter++
  const segment_id = `SG_${counter}`
  await fixture.vault.transcript.create({
    data: {
      room_id: room.room_id,
      user_id,
      transcript_segment_id: segment_id,
      transcript_language: language,
      transcript_text: text,
      transcript_started_ms: counter * 1000,
      transcript_ended_ms: counter * 1000 + 800,
    },
  })
  return segment_id
}

function explained(span_id: string, fields: Record<string, unknown> = {}) {
  return {
    clause_id: 'gdpr.art32.security',
    severity: 'info',
    span_ids: [span_id],
    statement: adel_statement,
    note: 'A payment card number was read aloud in the meeting.',
    certification: false,
    ...fields,
  }
}

const run = (ids: string[], options: { use_model?: boolean; timeout_ms?: number } = {}) =>
  adel_room_run(room_uid, ids, database, redis.redis as unknown as RedisClient, {
    packs,
    use_model: options.use_model ?? true,
    model_id: 'qwen3-30b-a3b',
    timeout_ms: options.timeout_ms,
  })

beforeEach(async () => {
  requests.length = 0
  answer = {}
  broadcast.mockReset()
  broadcast.mockResolvedValue(undefined as never)
  fixture = await create_test_vault()
  redis = create_test_redis()
  packs = [test_pack]
  room = await fixture.vault.room.create({
    data: { room_uid, room_title: 'Board', room_type: 'group', room_status: 'live', room_visibility: 'private', room_max_participants: 10, user_id: 1, room_started_at: new Date() },
  })
  for (const [user_id, role, status] of [
    [1, 'host', 'active'],
    [2, 'member', 'active'],
    [3, 'moderator', 'active'],
    [4, 'moderator', 'waiting'],
  ] as const)
    await fixture.vault.roomMember.create({ data: { room_id: room.room_id, user_id, room_member_role: role, room_member_status: status } })
  route_find.mockResolvedValue(fixture.vault as never)
})

afterEach(async () => {
  await fixture.close()
})

describe('adel_room_run with the Explainer', () => {
  test('a hit becomes a flag with a real clause; the model never sees the value', async () => {
    const span = await say('My card is 4111 1111 1111 1111, write it down')
    answer = explained(span)

    const result = await run([span])

    expect(result?.flags).toHaveLength(1)
    const flag = result!.flags[0]!
    expect(schema_adel_flag.parse(flag)).toMatchObject({
      pack_id: 'pack.gdpr',
      clause_id: 'gdpr.art32.security',
      // The clause's severity, not the model's "info".
      severity: 'high',
      evidence: { span_ids: [span] },
      certification: false,
      note: 'A payment card number was read aloud in the meeting.',
    })
    expect(flag).toMatchObject({ type: 'adel.flag', room_uid, detector_id: 'card' })
    // The host and the active moderator; not the member, not the waiting moderator.
    expect(result!.recipient_user_ids.sort()).toEqual([1, 3])

    // Red line: the phrase is masked before it reaches the model.
    const sent = JSON.stringify(requests[0]!.messages)
    expect(sent).not.toContain('4111 1111 1111 1111')
    expect(sent).toContain('card •••• 1111')
    expect(requests[0]!.response_format?.type).toBe('json_schema')

    const row = await fixture.vault.adelFlag.findFirstOrThrow()
    expect(row).toMatchObject({ adel_flag_source: 'model', adel_flag_detector_id: 'card', adel_flag_span_id: span, tenant_id: 'test-tenant' })
    const usage = await fixture.vault.aiUsage.findFirstOrThrow()
    expect(usage).toMatchObject({ ai_usage_agent: 'adel', ai_usage_profile: 'adel_explainer', ai_usage_outcome: 'flagged', ai_usage_tokens_in: 90 })
    const audit = await fixture.vault.audit.findMany({ orderBy: { audit_id: 'asc' } })
    expect(audit.map((entry) => entry.audit_action)).toEqual(['ai.tool.call', 'adel.flag'])
    expect(JSON.stringify(audit)).not.toContain('4111')
    expect(await ai_audit_verify(fixture.vault, room.room_id)).toEqual({ ok: true, rows: 2 })
  })

  test('the model can only pick a candidate clause; an invented one never hides the hit', async () => {
    const span = await say('My card is 4111 1111 1111 1111')
    answer = explained(span, { clause_id: 'gdpr.art99.invented' })

    const result = await run([span])

    // vLLM is told the only clause_ids it may write.
    const sent = requests[0] as unknown as { response_format: { json_schema: { schema: { properties: { clause_id: { enum: string[] } } } } } }
    expect(sent.response_format.json_schema.schema.properties.clause_id.enum).toEqual(['gdpr.art32.security'])
    // The invented clause is refused, and the rules still flag the card number.
    expect(result).toMatchObject({ flags: [{ clause_id: 'gdpr.art32.security', detector_id: 'card' }] })
    expect((await fixture.vault.adelFlag.findFirstOrThrow()).adel_flag_source).toBe('rules')
    expect((await fixture.vault.aiUsage.findFirstOrThrow()).ai_usage_outcome).toBe('model_invalid')
  })

  test("the participants' names are masked before the model", async () => {
    const span = await say('Karim, my card is 4111 1111 1111 1111')
    answer = explained(span)

    await run([span])

    const sent = JSON.stringify(requests[0]!.messages)
    expect(sent).not.toContain('Karim')
    expect(sent).toContain('[participant]')
  })

  test('a model that certifies is outside the schema: the rules write the flags instead', async () => {
    const span = await say('The admin password is Rabat2026! for now')
    answer = explained(span, { clause_id: 'gdpr.art32.security', certification: true })

    const result = await run([span])

    expect(result!.flags).toHaveLength(1)
    expect(result!.flags[0]).toMatchObject({ certification: false, detector_id: 'secret', clause_id: 'gdpr.art32.security' })
    expect((await fixture.vault.adelFlag.findMany()).map((row) => row.adel_flag_source)).toEqual(['rules'])
    expect((await fixture.vault.aiUsage.findMany()).map((row) => row.ai_usage_outcome)).toEqual(['model_invalid'])
  })

  test('a note that repeats the value is replaced', async () => {
    const span = await say('Send it to DE89 3704 0044 0532 0130 00 please')
    answer = explained(span, { note: 'The IBAN DE89 3704 0044 0532 0130 00 was said.' })

    const result = await run([span])

    expect(result!.flags[0]!.note).not.toContain('3704')
    expect(result!.flags[0]!.note).toBe('This pack flags a payment or secret value.')
  })
})

describe('adel_room_run without the model', () => {
  test("rules only: the most serious candidate clause, its host_line, no model call", async () => {
    const span = await say('We had a ransomware attack on the file server', 'en-US')

    const result = await run([span], { use_model: false })

    expect(requests).toHaveLength(0)
    expect(await fixture.vault.aiUsage.count()).toBe(0)
    expect(result!.flags.map((flag) => [flag.clause_id, flag.severity, flag.note])).toEqual([['gdpr.art33.breach', 'high', 'This pack flags a possible personal data breach.']])
  })

  test('no hit, no model call, no flag', async () => {
    const span = await say('The budget review is next on the agenda')

    const result = await run([span])

    expect(requests).toHaveLength(0)
    expect(result).toMatchObject({ flags: [], rejected: 0 })
  })

  test('a phrase read twice (retried batch) is flagged once', async () => {
    const span = await say('Call me on 06 12 34 56 78')

    await run([span], { use_model: false })
    const again = await run([span, span], { use_model: false })

    expect(again).toMatchObject({ flags: [], skipped: 1 })
    expect(await fixture.vault.adelFlag.count()).toBe(1)
  })

  test('phrases of another room are not read', async () => {
    const result = await run(['SG_not_here'], { use_model: false })
    expect(result).toMatchObject({ flags: [] })
  })
})

describe('the loop and delivery', () => {
  // The room stream as the loop reads it (XREADGROUP), with the acknowledgements recorded.
  function streams(entries: { type: string; data: Record<string, unknown> }[]) {
    const acked: string[] = []
    let given = false
    const send = async (command: string, args: string[]) => {
      if (command === 'XGROUP') return 'OK'
      if (command === 'XACK') {
        acked.push(...args.slice(2))
        return args.length - 2
      }
      if (command === 'XREADGROUP') {
        if (given) return null
        given = true
        return [[lib_room_stream_key(room_uid), entries.map((entry, index) => [`1-${index}`, ['type', entry.type, 'data', JSON.stringify(entry.data)]])]]
      }
      return await (redis.redis as unknown as RedisClient).send(command, args)
    }
    return { redis: { send } as unknown as RedisClient, acked }
  }

  test('new phrases on the stream are flagged, sent to the host and moderators, and acknowledged', async () => {
    const span = await say('Il est en arrêt maladie depuis lundi', 'fr-FR')
    await redis.redis.send('SADD', [lib_room_stream_active_key, room_uid])
    const fake = streams([
      { type: room_stream_event.transcript_segment, data: { room_uid, transcript_segment_id: span } },
      { type: room_stream_event.anis_question, data: { room_uid, anis_question_uid: 'q1' } },
    ])
    const loop = create_adel_loop(database, fake.redis, { consumer: 'test', packs, use_model: false })

    expect(await loop.tick()).toBe(1)

    expect(fake.acked).toEqual(['1-0', '1-1'])
    expect(broadcast).toHaveBeenCalledTimes(1)
    const [sent_room, topic, event, identities] = broadcast.mock.calls[0]!
    expect([sent_room, topic, identities]).toEqual([room_uid, room_topic.adel, ['user_1', 'user_3']])
    expect(event).toMatchObject({ type: 'adel.flag', clause_id: 'gdpr.art9.health', detector_id: 'health_terms_fr' })
    // The first time it sees a room, Adel audits which packs it watches with.
    const loaded = await fixture.vault.audit.findFirstOrThrow({ where: { audit_action: 'adel.pack.loaded' } })
    expect(loaded.audit_metadata).toMatchObject({ packs: [{ pack_id: 'pack.gdpr', pack_version: '0.0.0-test' }], model: false })
  })

  test("a password in someone's question warns them alone: not the host, not the list, not the audit", async () => {
    const ask = async (text: string, span_ids: string[] = []) => {
      const uid = crypto.randomUUID()
      await fixture.vault.anisQuestion.create({ data: { anis_question_uid: uid, room_id: room.room_id, user_id: 2, anis_question_text: text, anis_question_span_ids: span_ids } })
      return { type: room_stream_event.anis_question, data: { room_uid, anis_question_uid: uid, user_id: 2 } }
    }
    const azimuth_uid = crypto.randomUUID()
    await fixture.vault.azimuthQuery.create({ data: { azimuth_query_uid: azimuth_uid, room_id: room.room_id, tenant_id: 't', user_id: 3, azimuth_query_question: 'Sales for card 4111 1111 1111 1111', azimuth_query_language: 'en' } })
    await redis.redis.send('SADD', [lib_room_stream_active_key, room_uid])
    const fake = streams([
      await ask('Did I say the password is Sun2024! to them?'),
      await ask('Did we cover the budget?'),
      // Said aloud: the phrase itself is watched, for the host.
      await ask('the password is Sun2024!', ['SG_x']),
      { type: room_stream_event.azimuth_question, data: { room_uid, azimuth_query_uid: azimuth_uid } },
    ])
    const loop = create_adel_loop(database, fake.redis, { consumer: 'test', packs, use_model: false })
    expect(await loop.tick()).toBeGreaterThanOrEqual(2)

    // A flag for each pack with a clause for it; the page shows the person one warning.
    const sent = broadcast.mock.calls.map(([, , event, identities]) => [(event as { detector_id: string }).detector_id, (event as { private?: true }).private, identities].join())
    expect([...new Set(sent)]).toEqual(['secret,true,user_2', 'card,true,user_3'])
    expect(JSON.stringify(broadcast.mock.calls)).not.toMatch(/Sun2024|4111/)
    // The audit, which the host can read, does not say whose or why.
    expect(await fixture.vault.adelFlag.count({ where: { adel_flag_user_id: null } })).toBe(0)
    const audits = await fixture.vault.audit.findMany({ where: { audit_action: { startsWith: 'adel.flag' } } })
    expect([...new Set(audits.map((row) => `${row.audit_action} ${row.user_id}`))]).toEqual(['adel.flag.private null'])
    expect(JSON.stringify(audits)).not.toMatch(/secret|card|gdpr|user_2/)
  })

  test('no pack loaded: nothing is flagged, the room gets one adel.pack.rejected row, the host sees "pack not loaded"', async () => {
    const span = await say('My card is 4111 1111 1111 1111')
    await redis.redis.send('SADD', [lib_room_stream_active_key, room_uid])
    const fake = streams([{ type: room_stream_event.transcript_segment, data: { room_uid, transcript_segment_id: span } }])
    const loop = create_adel_loop(database, fake.redis, { consumer: 'test', packs: { error: lib_error.adel_pack_signature_invalid }, use_model: false })

    expect(await loop.tick()).toBe(0)
    await loop.tick()

    expect(fake.acked).toEqual(['1-0'])
    expect(await fixture.vault.adelFlag.count()).toBe(0)
    const rejected = await fixture.vault.audit.findMany({ where: { audit_action: 'adel.pack.rejected' } })
    expect(rejected).toHaveLength(1)
    expect(rejected[0]!.audit_metadata).toMatchObject({ code: 'adel-pack-signature-invalid', kept: null })
    expect(await fixture.vault.audit.count({ where: { audit_action: 'adel.pack.loaded' } })).toBe(0)
    // Once, to the host and the active moderator only.
    expect(broadcast).toHaveBeenCalledTimes(1)
    expect(broadcast.mock.calls[0]).toEqual([
      room_uid,
      room_topic.adel,
      { type: 'adel.pack', room_uid, state: 'not_loaded', code: 'adel-pack-signature-invalid', text: 'pack not loaded' },
      ['user_1', 'user_3'],
    ])
  })

  test('a rejected file with a previous good pack: adel.pack.rejected, then Adel watches with the kept version', async () => {
    const span = await say('Il est en arrêt maladie depuis lundi', 'fr-FR')
    await redis.redis.send('SADD', [lib_room_stream_active_key, room_uid])
    const fake = streams([{ type: room_stream_event.transcript_segment, data: { room_uid, transcript_segment_id: span } }])
    const kept: adel_pack_loaded = { ...test_pack, signature: 'verified', kept: { code: 'adel-pack-signature-invalid' } }
    const loop = create_adel_loop(database, fake.redis, { consumer: 'test', packs: [kept], use_model: false })

    expect(await loop.tick()).toBe(1)

    const rejected = await fixture.vault.audit.findFirstOrThrow({ where: { audit_action: 'adel.pack.rejected' } })
    expect(rejected.audit_metadata).toMatchObject({ pack_id: 'pack.gdpr', code: 'adel-pack-signature-invalid', kept: '0.0.0-test' })
    const loaded = await fixture.vault.audit.findFirstOrThrow({ where: { audit_action: 'adel.pack.loaded' } })
    expect(loaded.audit_metadata).toMatchObject({ packs: [{ pack_id: 'pack.gdpr', pack_version: '0.0.0-test', kept: true }] })
    expect((await fixture.vault.adelFlag.findFirstOrThrow()).adel_flag_pack_version).toBe('0.0.0-test')
    expect(await ai_audit_verify(fixture.vault, room.room_id)).toMatchObject({ ok: true })
  })

  test('a broadcast failure is logged, not thrown', async () => {
    broadcast.mockRejectedValue(new Error('livekit down'))
    const span = await say('Call me on 06 12 34 56 78')
    const result = await run([span], { use_model: false })
    expect(await adel_deliver(result!)).toBe(0)
  })
})

describe('GET /adel/flag', () => {
  const authorize = spyOn(service_room, 'authorize')
  afterAll(() => authorize.mockRestore())

  async function as(role: string, status = 'active') {
    const member = { room_member_role: role, room_member_status: status }
    authorize.mockResolvedValue({ vault: fixture.vault, room, member } as never)
    return await service_adel.flag_find({ room_uid }, { user_id: 1 } as never, database, redis.redis as unknown as RedisClient)
  }

  test('the host and moderators read the flags, oldest first', async () => {
    await run([await say('Call me on 06 12 34 56 78')], { use_model: false })
    await run([await say('My card is 4111 1111 1111 1111')], { use_model: false })

    const host = await as('host')
    expect(host.data.map((flag) => flag.detector_id)).toEqual(['phone', 'card'])
    expect(host.data[1]).toMatchObject({ statement: adel_statement, certification: false, pack_id: 'pack.gdpr' })
    expect((await as('moderator')).data).toHaveLength(2)
  })

  test("a flag on someone's own question is not in the list, even for the host", async () => {
    await run([await say('Call me on 06 12 34 56 78')], { use_model: false })
    const uid = crypto.randomUUID()
    await fixture.vault.anisQuestion.create({ data: { anis_question_uid: uid, room_id: room.room_id, user_id: 2, anis_question_text: 'the password is Sun2024!' } })
    const own = await adel_question_run(room_uid, [{ agent: 'anis', uid }], database, redis.redis as unknown as RedisClient, { packs, use_model: false })
    expect(own[0]!.flags.length).toBeGreaterThan(0)
    expect((await as('host')).data.map((flag) => flag.detector_id)).toEqual(['phone'])
  })

  test('members, viewers and people still waiting cannot', async () => {
    for (const [role, status] of [['member', 'active'], ['viewer', 'active'], ['moderator', 'waiting']] as const) {
      let error: unknown = null
      try {
        await as(role, status)
      } catch (caught) {
        error = caught
      }
      expect(error).toBe(lib_error.forbidden)
    }
  })
})

describe('agent_adel (watch workflow entry)', () => {
  // agent_adel loads the shipped pilot pack (pack.gdpr), unsigned: in dev only.
  const saved = { env: process.env.ENV, key: process.env.ADEL_PACK_PUBLIC_KEY, packs: process.env.ADEL_PACKS }
  beforeAll(() => {
    process.env.ENV = 'dev'
    process.env.ADEL_PACKS = 'gdpr'
    delete process.env.ADEL_PACK_PUBLIC_KEY
  })
  afterAll(() => {
    for (const [name, value] of [['ENV', saved.env], ['ADEL_PACK_PUBLIC_KEY', saved.key], ['ADEL_PACKS', saved.packs]] as const)
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
  })
  const watch = (input: Partial<Parameters<typeof adel_watch_span>[0]>, use_model = false) =>
    adel_watch_span({ tenant_id: 'test-tenant', meeting_id: room_uid, span_id: '', text: '', ...input }, { database, redis: redis.redis as never }, { use_model })

  test('the same run as the loop: the phrase is read from the vault, saved, audited and sent', async () => {
    const span = await say('Le mot de passe du wifi est Rabat2026!', 'fr-FR')

    const reply = await watch({ span_id: span, text: 'whatever the caller sends' })

    expect(reply).toMatchObject({ model: 'rules', flags: 1 })
    expect(reply.text).toBe('high: gdpr.secret.1 (pack.gdpr 1.0.0-pilot). This pack flags a possible secret spoken into the meeting.')
    const row = await fixture.vault.adelFlag.findFirstOrThrow()
    // The flag points at the phrase, not at the meeting.
    expect(row.adel_flag_span_id).toBe(span)
    expect(await fixture.vault.audit.count({ where: { audit_action: 'adel.flag' } })).toBe(1)
    expect(broadcast).toHaveBeenCalledTimes(1)
    // The loop seeing the same phrase later flags nothing new.
    expect((await watch({ span_id: span })).text).toBe('Already flagged.')
  })

  test('with Qwen3 on, the model field names the model', async () => {
    const span = await say('The password is Rabat2026! for the demo')
    answer = explained(span, { clause_id: 'gdpr.secret.1' })
    const reply = await watch({ span_id: span }, true)
    expect(reply).toMatchObject({ model: 'qwen3-30b-a3b', flags: 1 })
  })

  test('another tenant, an empty phrase id or an unknown meeting are refused', async () => {
    expect((await watch({ tenant_id: 'other', span_id: 'SG_1' })).text).toBe('Adel cannot watch another company.')
    expect((await watch({ span_id: '' })).text).toBe('Adel needs the meeting and the phrase id.')
    expect((await watch({ meeting_id: ' ', span_id: 'SG_1' })).text).toBe('Adel needs the meeting and the phrase id.')
    route_find.mockRejectedValueOnce(lib_error.room_not_found)
    expect((await watch({ span_id: 'SG_1' })).text).toBe('Adel could not find this meeting.')
    expect(await fixture.vault.adelFlag.count()).toBe(0)
  })
})

describe('one flag per phrase, pack and clause', () => {
  test('a card number said with the words "card number" is one flag, named after the number', async () => {
    const span = await say('My card number is 4111 1111 1111 1111')
    const result = await run([span], { use_model: false })
    expect(result!.flags.map((flag) => [flag.pack_id, flag.clause_id, flag.detector_id])).toEqual([['pack.gdpr', 'gdpr.art32.security', 'card']])
  })

  test('the same word in two languages is one flag', async () => {
    const mixed = await say('Karim est مريض, il a un cancer', 'fr-FR')
    const untagged = await say('We had a ransomware attack', '')
    const result = await run([mixed, untagged], { use_model: false })
    const keys = result!.flags.map((flag) => `${flag.evidence.span_ids[0]} ${flag.pack_id} ${flag.clause_id}`)
    expect(keys).toEqual([...new Set(keys)])
    expect(keys.filter((key) => key.startsWith(mixed))).toEqual([`${mixed} pack.gdpr gdpr.art9.health`])
    expect(keys.filter((key) => key.startsWith(untagged))).toEqual([`${untagged} pack.gdpr gdpr.art33.breach`])
  })
})

describe('the pilot packs (book §12)', () => {
  const load = async (name: string) => await adel_pack_selection({ packs: name, overlay: '', env: 'dev', public_key: '' })

  test('Friday check 4: "mot de passe" with pack.gdpr gives one gdpr.secret.1 flag, certification false; a repeat adds none', async () => {
    packs = await load('gdpr')
    const span = await say('Il faut changer le mot de passe', 'fr-FR')

    const result = await run([span], { use_model: false })

    expect(result!.flags).toHaveLength(1)
    expect(schema_adel_flag.parse(result!.flags[0])).toMatchObject({
      pack_id: 'pack.gdpr',
      pack_version: '1.0.0-pilot',
      clause_id: 'gdpr.secret.1',
      severity: 'high',
      certification: false,
      note: 'This pack flags a possible secret spoken into the meeting.',
    })
    expect(result!.flags[0]!.detector_id).toBe('term.gdpr.secret.1')
    expect(await run([span], { use_model: false })).toMatchObject({ flags: [], skipped: 1 })
    expect(await fixture.vault.adelFlag.count()).toBe(1)
  })

  test('the model never sees what follows the words, and its line is kept when it is safe', async () => {
    packs = await load('gdpr')
    const span = await say('The password is hunter for the demo')
    answer = explained(span, { clause_id: 'gdpr.secret.1', note: 'A password was spoken aloud in the meeting.' })

    const result = await run([span])

    const sent = JSON.stringify(requests[0]!.messages)
    expect(sent).not.toContain('hunter')
    expect(sent).toContain('password is […]')
    expect(sent).toContain('This pack flags a possible secret spoken into the meeting.')
    expect(result!.flags[0]).toMatchObject({ clause_id: 'gdpr.secret.1', note: 'A password was spoken aloud in the meeting.' })
    expect((await fixture.vault.adelFlag.findFirstOrThrow()).adel_flag_source).toBe('model')
  })

  test('what the pilot pack does not name is not flagged, and costs no model call', async () => {
    packs = await load('gdpr')
    const span = await say('My card is 4111 1111 1111 1111 and she is on sick leave')

    expect(await run([span])).toMatchObject({ flags: [] })
    expect(requests).toHaveLength(0)
  })

  test('two clauses in one phrase are two flags', async () => {
    packs = await load('gdpr')
    const span = await say('Send me your passport number and the api key')

    const result = await run([span], { use_model: false })

    expect(result!.flags.map((flag) => flag.clause_id).sort()).toEqual(['gdpr.identifier.1', 'gdpr.secret.1'])
  })

  test('DORA and NIS2 are the same Adel with another pack', async () => {
    packs = await load('dora')
    const ict = await say('We still run unpatched production servers')
    expect((await run([ict], { use_model: false }))!.flags.map((flag) => [flag.pack_id, flag.clause_id, flag.severity, flag.note])).toEqual([
      ['pack.dora', 'dora.ict.1', 'watch', 'This pack flags ICT-risk language. It is not a resilience certification.'],
    ])
    packs = await load('nis2')
    const incident = await say('Il y a un incident non déclaré depuis lundi', 'fr-FR')
    expect((await run([incident], { use_model: false }))!.flags.map((flag) => [flag.pack_id, flag.clause_id])).toEqual([['pack.nis2', 'nis2.incident.1']])
  })
})

describe('"are we compliant?" (book §7.2)', () => {
  const ask = (loaded: readonly adel_pack_loaded[] | null = packs) => adel_answer(room_uid, database, redis.redis as unknown as RedisClient, loaded)

  test('no flag: the pack version, "no open flags" and the fixed line', async () => {
    const answer = await ask()
    expect(answer).toEqual({
      flags: 0,
      text: ['Pack: pack.gdpr 0.0.0-test.', 'No open flags in this meeting.', adel_answer_fixed_line].join('\n'),
    })
    expect(answer!.text).not.toMatch(/\bcompliant\b|conforme/i)
    const row = await fixture.vault.audit.findFirstOrThrow({ where: { audit_action: 'adel.answer' } })
    expect(row.audit_metadata).toMatchObject({ flags: 0, pack_loaded: true, packs: [{ pack_id: 'pack.gdpr', pack_version: '0.0.0-test' }] })
  })

  test('the open flags, most serious first, one line per clause, without the values', async () => {
    const spans = [
      await say('Il est en arrêt maladie depuis lundi', 'fr-FR'),
      await say('My card is 4111 1111 1111 1111'),
      await say('The IBAN is FR76 3000 6000 0112 3456 7890 189'),
    ]
    await run(spans, { use_model: false })

    const answer = await ask()

    expect(answer!.flags).toBe(3)
    expect(answer!.text.split('\n')).toEqual([
      'Pack: pack.gdpr 0.0.0-test.',
      'Open flags in this meeting: 3.',
      '- high gdpr.art32.security, 2×: This pack flags a payment or secret value.',
      '- watch gdpr.art9.health, 1×: This pack flags health information.',
      adel_answer_fixed_line,
    ])
    expect(answer!.text).not.toContain('4111')
    expect(answer!.text).not.toContain('FR76')
  })

  test('flags of another pack version say which; a kept pack says so; no pack says "pack not loaded"', async () => {
    await run([await say('My card is 4111 1111 1111 1111')], { use_model: false })
    const newer = { ...test_pack, pack_version: '0.0.1-test' }
    expect((await ask([newer]))!.text).toContain('- high gdpr.art32.security (pack.gdpr 0.0.0-test), 1×:')
    expect((await ask([{ ...test_pack, kept: { code: 'adel-pack-signature-invalid' } }]))!.text).toContain(
      'Pack: pack.gdpr 0.0.0-test (previous good version: the new file was rejected).',
    )
    const none = (await ask(null))!.text.split('\n')
    expect(none[0]).toBe('Pack not loaded: Adel writes no flags.')
    expect(none.at(-1)).toBe(adel_answer_fixed_line)
  })

  test('an unknown meeting or another tenant gets no answer', async () => {
    route_find.mockRejectedValueOnce(lib_error.room_not_found)
    expect(await ask()).toBeNull()
    expect(await agent_adel_answer({ tenant_id: 'other', meeting_id: room_uid, text: 'are we compliant?' })).toEqual({
      text: 'Adel cannot answer for another company.',
      model: 'rules',
    })
  })
})
