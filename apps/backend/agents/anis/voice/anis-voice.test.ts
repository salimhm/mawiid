import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test'
import type { RedisClient } from 'bun'
import type { create_database_client } from '@db/client.db'
import type { Room } from '@db/generated/tenant/client.ts'
import { create_test_redis, create_test_vault } from '@db/test-vault.db'
import { MockLanguageModelV3 } from 'ai/test'
import { service_room_route } from '@module/main/participants/room-route.service'
import * as catalog from '@agents/azimuth/catalog/catalog.ai'
import { anis_voice_answer } from '@agents/anis/voice/anis-voice.run.ai'

// A stand-in for vLLM's OpenAI-compatible API, as the real one behaves: with a JSON schema
// forced it answers in JSON and never calls a tool; without one it calls a tool first.
type fake_request = { model: string; messages: { role: string; content?: unknown }[]; tools?: { function: { name: string } }[]; response_format?: { type: string } }
const requests: fake_request[] = []
let final_answer: Record<string, unknown> = {}
const fake_key = 'test-key'
let server: ReturnType<typeof Bun.serve>

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    async fetch(request) {
      if (request.headers.get('authorization') !== `Bearer ${fake_key}`) return new Response('no', { status: 401 })
      const body = (await request.json()) as fake_request
      requests.push(body)
      const has_tool_result = body.messages.some((message) => message.role === 'tool') || body.response_format?.type === 'json_schema'
      const message = has_tool_result
        ? { role: 'assistant', content: JSON.stringify(final_answer) }
        : {
            role: 'assistant',
            content: null,
            tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'meeting_search_transcript', arguments: '{"query":"budget"}' } }],
          }
      return Response.json({
        id: 'x',
        object: 'chat.completion',
        created: 0,
        model: body.model,
        choices: [{ index: 0, message, finish_reason: has_tool_result ? 'stop' : 'tool_calls' }],
        usage: { prompt_tokens: 120, completion_tokens: 30, total_tokens: 150 },
      })
    },
  })
  process.env.LOCAL_LLM_BASE_URL = `http://127.0.0.1:${server.port}/v1`
  process.env.LOCAL_LLM_BASE_API_KEY = fake_key
  process.env.LOCAL_LLM_MODEL = 'qwen3-30b-a3b'
})

afterAll(() => {
  server.stop(true)
  route_find.mockRestore()
})

const route_find = spyOn(service_room_route, 'find')
const room_uid = '00000000-0000-4000-8000-000000000007'
const database = { main_db: { user: { findMany: mock(async () => []) } } } as unknown as ReturnType<typeof create_database_client>
let fixture: Awaited<ReturnType<typeof create_test_vault>>
let room: Room
let redis: ReturnType<typeof create_test_redis>

async function question(text = 'Did we cover the budget?') {
  const uid = crypto.randomUUID()
  await fixture.vault.anisQuestion.create({ data: { anis_question_uid: uid, room_id: room.room_id, user_id: 2, anis_question_text: text } })
  return uid
}

beforeEach(async () => {
  requests.length = 0
  fixture = await create_test_vault()
  redis = create_test_redis()
  room = await fixture.vault.room.create({
    data: { room_uid, room_title: 'Plan', room_type: 'group', room_status: 'live', room_visibility: 'private', room_max_participants: 10, user_id: 1, room_started_at: new Date() },
  })
  await fixture.vault.roomBrief.create({ data: { room_id: room.room_id, user_id: 1, room_brief_goal: '', room_brief_minutes: 30 } })
  await fixture.vault.roomAgendaItem.create({
    data: { room_id: room.room_id, room_agenda_item_key: 'p1', room_agenda_item_title: 'Budget review', room_agenda_item_position: 0, room_agenda_item_covered_span_ids: [] },
  })
  await fixture.vault.transcript.create({
    data: { room_id: room.room_id, user_id: 1, transcript_segment_id: 'SG_1', transcript_language: 'en-US', transcript_text: 'The budget review is done, costs are fine.', transcript_started_ms: 0, transcript_ended_ms: 900 },
  })
  route_find.mockResolvedValue(fixture.vault as never)
  final_answer = {
    answer: 'Yes, the budget was reviewed: costs are fine.',
    span_ids: ['SG_1', 'SG_999'],
    covered: [{ goal_id: 'p1', span_ids: ['SG_1'] }],
    uncovered: [],
    not_sure: [],
  }
})

afterEach(async () => {
  await fixture.close()
})

const send = () => redis.redis as unknown as RedisClient

describe('Anis Voice through the local OpenAI-compatible server', () => {
  test('reads the meeting with its tools, answers in the schema, and the Citation Check drops the invented span', async () => {
    // The Clerk saw the point covered: the model's covered claim stands.
    await fixture.vault.roomAgendaItem.updateMany({ data: { room_agenda_item_state: 'covered', room_agenda_item_covered_span_ids: ['SG_1'] } })
    const uid = await question('What did we say about the budget?')

    const outcome = await anis_voice_answer(room_uid, uid, database, send())

    expect(outcome).toEqual({
      room_uid,
      anis_question_uid: uid,
      user_id: 2,
      status: 'answered',
      answer: {
        question_id: uid,
        answer: 'Yes, the budget was reviewed: costs are fine.',
        span_ids: ['SG_1'],
        covered: [{ goal_id: 'p1', span_ids: ['SG_1'] }],
        uncovered: [],
        not_sure: [],
      },
    })

    // One schema-forced call (vLLM calls no tools then): the code read the meeting with Anis's
    // tools and gave it to the model, agenda and phrases with their ids.
    expect(requests).toHaveLength(1)
    expect(requests[0]!.model).toBe('qwen3-30b-a3b')
    expect(requests[0]!.tools).toBeUndefined()
    expect(requests[0]!.response_format?.type).toBe('json_schema')
    const sent = JSON.stringify(requests[0]!.messages)
    expect(sent).toContain('"goal_id\\":\\"p1\\"')
    expect(sent).toContain('Budget review')
    expect(sent).toContain('SG_1')

    const saved = await fixture.vault.anisQuestion.findFirst({ where: { anis_question_uid: uid } })
    expect(saved?.anis_question_status).toBe('answered')
    const usage = await fixture.vault.aiUsage.findFirst()
    expect(usage).toMatchObject({ ai_usage_agent: 'anis', ai_usage_profile: 'anis_voice', ai_usage_model: 'qwen3-30b-a3b', ai_usage_outcome: 'answered', user_id: 2 })
    expect(usage!.ai_usage_tokens_in).toBeGreaterThan(0)
    expect(usage!.tenant_id).toBe('test-tenant')
    // Red line 11: neither the usage row nor the audit holds the question or the answer.
    const audits = await fixture.vault.audit.findMany()
    // Each read is a tool call through the Tool Broker, audited like one the model makes.
    expect(audits.filter((audit) => audit.audit_action === 'ai.tool.call')).toHaveLength(7)
    expect(audits.filter((audit) => audit.audit_action === 'anis.answer')).toHaveLength(1)
    const anis_audit = audits.find((audit) => audit.audit_action === 'anis.answer')!
    expect(anis_audit.audit_metadata).toMatchObject({ outcome: 'answered', dropped: 1 })
    expect(JSON.stringify([usage, audits])).not.toContain('budget')
  })

  test('an answer that is only the list counts as an answer (architecture §5.1)', async () => {
    const uid = await question('What is still open?')
    final_answer = { answer: '', span_ids: [], covered: [], uncovered: [{ goal_id: 'p1', title: 'x', evidence: 'no covering span' }], not_sure: [] }

    const outcome = await anis_voice_answer(room_uid, uid, database, send())

    expect(outcome?.status).toBe('answered')
    // A coverage question is answered from the Clerk's state (guideline §7.1), in words too.
    expect(outcome?.answer).toMatchObject({ question_id: uid, answer: 'Not covered yet: Budget review.', uncovered: [{ goal_id: 'p1', title: 'Budget review', evidence: 'no covering span' }] })
  })

  test('a point the Clerk has not seen covered is never reported covered (seen with Qwen3)', async () => {
    const uid = await question()

    const outcome = await anis_voice_answer(room_uid, uid, database, send())

    expect(outcome?.answer).toMatchObject({ answer: 'Not covered yet: Budget review.', covered: [], uncovered: [{ goal_id: 'p1' }] })
  })

  test('the model reads at most 12 phrases: the best matches, then the latest', async () => {
    for (let n = 2; n <= 40; n++)
      await fixture.vault.transcript.create({
        data: { room_id: room.room_id, user_id: 1, transcript_segment_id: `SG_${n}`, transcript_language: 'en-US', transcript_text: `Line number ${n}.`, transcript_started_ms: n * 1000, transcript_ended_ms: n * 1000 + 900, created_at: new Date(Date.now() + n * 1000) },
      })
    await anis_voice_answer(room_uid, await question('What about the budget?'), database, send())
    const ids = [...new Set(JSON.stringify(requests[0]!.messages).match(/SG_\d+/g))]
    expect(ids).toEqual(['SG_1', ...Array.from({ length: 11 }, (_, index) => `SG_${index + 30}`)])
  })

  test('red line 7: a claim without a phrase is not shown, and the gap is named', async () => {
    final_answer = { answer: 'Karim agreed to the plan.', span_ids: [], covered: [], uncovered: [], not_sure: [] }
    const claim = await anis_voice_answer(room_uid, await question('What did Karim agree to?'), database, send())
    expect(claim).toMatchObject({ status: 'failed', answer: { answer: '', not_sure: [{ point: 'the question', reason: 'citation' }] } })
    final_answer = { ...final_answer, answer: '' }
    expect((await anis_voice_answer(room_uid, await question('Did Karim agree?'), database, send()))?.answer.not_sure).toEqual([{ point: 'the question', reason: 'citation' }])
    // The clock and the people come from the platform.
    final_answer = { ...final_answer, answer: 'You have four minutes.' }
    expect((await anis_voice_answer(room_uid, await question('How many minutes are left?'), database, send()))?.answer.answer).toBe('You have four minutes.')
  })

  test('a phrase of the meeting that was not given to this answer cannot be cited', async () => {
    for (let n = 2; n <= 40; n++)
      await fixture.vault.transcript.create({
        data: { room_id: room.room_id, user_id: 1, transcript_segment_id: `SG_${n}`, transcript_language: 'en-US', transcript_text: `Line number ${n}.`, transcript_started_ms: n * 1000, transcript_ended_ms: n * 1000 + 900, created_at: new Date(Date.now() + n * 1000) },
      })
    final_answer = { answer: 'Costs are fine.', span_ids: ['SG_1', 'SG_5'], covered: [], uncovered: [], not_sure: [] }
    // SG_5 exists in the meeting, but neither matches the question nor is recent.
    const outcome = await anis_voice_answer(room_uid, await question('What about the budget?'), database, send())
    expect(outcome?.answer).toMatchObject({ answer: 'Costs are fine.', span_ids: ['SG_1'] })
  })

  test('answers a question once', async () => {
    const uid = await question()
    await anis_voice_answer(room_uid, uid, database, send())
    expect(await anis_voice_answer(room_uid, uid, database, send())).toBeNull()
    expect(await anis_voice_answer(room_uid, crypto.randomUUID(), database, send())).toBeNull()
  })
})

describe('Anis Voice when the model fails', () => {
  test('a timeout gives model_unavailable with the open points, never a guess', async () => {
    const uid = await question()
    const slow = new MockLanguageModelV3({
      doGenerate: async (options: { abortSignal?: AbortSignal }) =>
        await new Promise((_resolve, reject) => options.abortSignal?.addEventListener('abort', () => reject(options.abortSignal!.reason))),
    } as never)

    const outcome = await anis_voice_answer(room_uid, uid, database, send(), { model: slow, model_id: 'test', timeout_ms: 50 })

    expect(outcome?.status).toBe('failed')
    expect(outcome?.answer).toEqual({
      question_id: uid,
      answer: '',
      span_ids: [],
      covered: [],
      uncovered: [{ goal_id: 'p1', title: 'Budget review', evidence: 'no covering span' }],
      not_sure: [{ point: 'the question', reason: 'model_unavailable' }],
    })
    expect((await fixture.vault.aiUsage.findFirst())?.ai_usage_outcome).toBe('timeout')
  })

  test('the model is down: the Clerk lists, critical first, with the asker\'s own private points only', async () => {
    await fixture.vault.roomAgendaItem.updateMany({ data: { room_agenda_item_state: 'covered', room_agenda_item_covered_span_ids: ['SG_1'] } })
    await fixture.vault.roomAgendaItem.create({
      data: { room_id: room.room_id, room_agenda_item_key: 'p2', room_agenda_item_title: 'Venue', room_agenda_item_position: 1, room_agenda_item_state: 'touched', room_agenda_item_covered_span_ids: [] },
    })
    for (const [user_id, title] of [[2, 'Hiring'], [3, 'Secret of user 3']] as const) {
      await fixture.vault.roomPrivateBrief.create({ data: { room_id: room.room_id, user_id, room_private_brief_goal: '', room_private_brief_minutes: 30 } })
      await fixture.vault.roomPrivateItem.create({
        data: { room_id: room.room_id, user_id, room_private_item_key: 'x', room_private_item_title: title, room_private_item_critical: true, room_private_item_position: 0, room_private_item_covered_span_ids: [] },
      })
    }
    const uid = await question('What did Karim say?')
    const down = new MockLanguageModelV3({ doGenerate: async () => { throw new Error('connect ECONNREFUSED') } } as never)

    const outcome = await anis_voice_answer(room_uid, uid, database, send(), { model: down, model_id: 'test' })

    expect(outcome?.status).toBe('failed')
    expect(outcome?.answer).toEqual({
      question_id: uid,
      answer: '',
      span_ids: [],
      covered: [{ goal_id: 'p1', span_ids: ['SG_1'] }],
      uncovered: [
        { goal_id: 'mine:x', title: 'Hiring', evidence: 'no covering span' },
        { goal_id: 'p2', title: 'Venue', evidence: 'no covering span' },
      ],
      not_sure: [{ point: 'the question', reason: 'model_unavailable' }],
    })
    expect((await fixture.vault.aiUsage.findFirst())?.ai_usage_outcome).toBe('error')
  })

  test('the 8 s budget counts from the question: time spent waiting for a model slot is part of it', async () => {
    const uid = crypto.randomUUID()
    await fixture.vault.anisQuestion.create({
      data: { anis_question_uid: uid, room_id: room.room_id, user_id: 2, anis_question_text: 'Did we cover the budget?', created_at: new Date(Date.now() - 7_900) },
    })
    let given_ms = 0
    const slow = new MockLanguageModelV3({
      doGenerate: async (options: { abortSignal?: AbortSignal }) => {
        const began = Date.now()
        return await new Promise((_resolve, reject) =>
          options.abortSignal?.addEventListener('abort', () => {
            given_ms = Date.now() - began
            reject(options.abortSignal!.reason)
          }),
        )
      },
    } as never)

    const outcome = await anis_voice_answer(room_uid, uid, database, send(), { model: slow, model_id: 'test' })

    // 100 ms were left, so the call got the one-second floor, not a fresh 8 s.
    expect(outcome?.status).toBe('failed')
    expect(given_ms).toBeLessThan(2_000)
    expect((await fixture.vault.aiUsage.findFirst())?.ai_usage_outcome).toBe('timeout')
  })

  test('an answer outside the schema is not used', async () => {
    const uid = await question()
    final_answer = { answer: 'Yes', certification: true }

    const outcome = await anis_voice_answer(room_uid, uid, database, send())

    expect(outcome?.status).toBe('failed')
    expect(outcome?.answer.not_sure).toEqual([{ point: 'the question', reason: 'schema' }])
    expect((await fixture.vault.aiUsage.findFirst())?.ai_usage_outcome).toBe('invalid')
    // One retry, then not_sure.
    expect(requests.length).toBeLessThanOrEqual(2)
  })
})

describe('questions that need company data', () => {
  const none = { answer: '', span_ids: [], covered: [], uncovered: [], not_sure: [] }
  const needs = [{ point: 'the question', reason: 'needs_azimuth' }]
  const ask = async (text: string, answer: Record<string, unknown>) => {
    final_answer = { ...none, ...answer }
    return await anis_voice_answer(room_uid, await question(text), database, send())
  }

  test('the model says so: the code, and no figure that nothing backs', async () => {
    const outcome = await ask('What was our revenue last year?', { answer: 'About 5 million.', not_sure: [{ point: 'revenue', reason: 'Needs Azimuth: company data' }] })
    expect(outcome).toMatchObject({ status: 'answered', answer: { ...none, not_sure: needs } })
    expect((await fixture.vault.aiUsage.findFirst())?.ai_usage_outcome).toBe('needs_azimuth')
  })

  test('the model gives the reason in the answer’s language: still the code', async () => {
    const outcome = await ask('Quel était notre chiffre d’affaires en 2025 ?', { not_sure: [{ point: 'chiffre d’affaires', reason: 'Nécessite Azimuth' }] })
    expect(outcome).toMatchObject({ status: 'answered', answer: { ...none, not_sure: needs } })
  })

  test('a question named for Azimuth, or a data question on a catalog term, gets the code even when the model guesses', async () => {
    expect((await ask('Azimuth, what is the approved bridge?', { answer: 'It is 75.' }))?.answer).toMatchObject({ answer: '', not_sure: needs })
    const terms = spyOn(catalog, 'azimuth_catalog_terms').mockResolvedValue(['sales'])
    try {
      expect((await ask('Anis, how much were Q3 sales?', { answer: 'They were 5 million.' }))?.answer).toMatchObject({ answer: '', not_sure: needs })
    } finally {
      terms.mockRestore()
    }
  })

  test('a figure said in the meeting is answered, with its phrase', async () => {
    const outcome = await ask('Azimuth, how are the costs?', { answer: 'Costs are fine.', span_ids: ['SG_1'] })
    expect(outcome?.answer).toMatchObject({ answer: 'Costs are fine.', span_ids: ['SG_1'], not_sure: [] })
  })

  test('other questions are left alone', async () => {
    const outcome = await ask('When does the meeting end?', { answer: 'In four minutes.' })
    expect(outcome).toMatchObject({ status: 'answered', answer: { answer: 'In four minutes.', not_sure: [] } })
  })
})
