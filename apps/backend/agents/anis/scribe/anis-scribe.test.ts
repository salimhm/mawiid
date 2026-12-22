import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test'
import type { RedisClient } from 'bun'
import type { create_database_client } from '@db/client.db'
import type { Room } from '@db/generated/tenant/client.ts'
import { create_test_redis, create_test_vault } from '@db/test-vault.db'
import { lib_scribe_due_key } from '@lib/room-stream.lib'
import type { type_anis_recap } from '@contracts/room'
import { service_room_route } from '@module/main/participants/room-route.service'
import * as scribe_run from '@agents/anis/scribe/anis-scribe.run.ai'
import { anis_scribe_draft } from '@agents/anis/scribe/anis-scribe.run.ai'
import { create_scribe_loop, scribe_attempts_max, scribe_retry_ms } from '@agents/anis/scribe/anis-scribe-loop.ai'
import { create_ai_slots } from '@ai/slots.ai'

// A stand-in for vLLM: reads the chunk it was given and answers with lines that cite a real
// span, an invented one, and owners on and off the roster.
type chunk = { spans: { span_id: string; user_id: number; text: string }[] }
const chunks_seen: chunk[] = []
let in_flight = 0
let max_in_flight = 0
let chunk_delay_ms = 0
let server: ReturnType<typeof Bun.serve>

function user_input(messages: { role: string; content: unknown }[]): chunk {
  const content = messages.find((message) => message.role === 'user')?.content
  const text = typeof content === 'string' ? content : (content as { text?: string }[]).map((part) => part.text ?? '').join('')
  return JSON.parse(text.slice(text.indexOf('{'))) as chunk
}

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    async fetch(request) {
      const body = (await request.json()) as { model: string; messages: { role: string; content: unknown }[] }
      const input = user_input(body.messages)
      chunks_seen.push(input)
      in_flight++
      max_in_flight = Math.max(max_in_flight, in_flight)
      await Bun.sleep(chunk_delay_ms)
      in_flight--
      const first = input.spans[0]!.span_id
      const answer = {
        summary: [
          { text: `Discussed: ${input.spans[0]!.text}`, span_ids: [first, 'SG_999'] },
          { text: 'Something nobody said', span_ids: ['SG_404'] },
        ],
        decisions: [
          { text: 'Budget approved', span_ids: [first] },
          { text: 'An invented decision', span_ids: ['SG_777'] },
        ],
        action_items: [
          { text: 'Send the budget', proposed_owner_user_id: 2, due: 'Friday', span_ids: [first] },
          { text: 'Book the room', proposed_owner_user_id: 99, due: null, span_ids: [first] },
        ],
      }
      return Response.json({
        id: 'x',
        object: 'chat.completion',
        created: 0,
        model: body.model,
        choices: [{ index: 0, message: { role: 'assistant', content: JSON.stringify(answer) }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 300, completion_tokens: 80 },
      })
    },
  })
  process.env.MODEL_GATEWAY_URL = `http://127.0.0.1:${server.port}/v1`
  process.env.LOCAL_LLM_BASE_API_KEY = 'k'
  process.env.SERVED_MODEL_NAME = 'qwen3-30b-a3b'
  process.env.MAWIID_TENANT_ID = 'acme'
})

const saved_tenant = process.env.MAWIID_TENANT_ID
afterAll(() => {
  server.stop(true)
  route_find.mockRestore()
  process.env.MAWIID_TENANT_ID = saved_tenant
})

const route_find = spyOn(service_room_route, 'find')
const room_uid = '00000000-0000-4000-8000-000000000009'
const started = new Date('2026-12-08T10:00:00.000Z')
const at = (seconds: number) => new Date(started.getTime() + seconds * 1000)
const database = {
  main_db: {
    user: {
      findMany: mock(async () => [
        { user_id: 1, user_first_name: 'Sara', user_last_name: 'A' },
        { user_id: 2, user_first_name: 'Omar', user_last_name: 'B' },
      ]),
    },
  },
} as unknown as ReturnType<typeof create_database_client>
let fixture: Awaited<ReturnType<typeof create_test_vault>>
let room: Room
let redis: ReturnType<typeof create_test_redis>

async function say(id: string, user_id: number, text: string, seconds: number, language = 'en-US', translation?: [string, string]) {
  const row = await fixture.vault.transcript.create({
    data: { room_id: room.room_id, user_id, transcript_segment_id: id, transcript_language: language, transcript_text: text, transcript_started_ms: seconds * 1000, transcript_ended_ms: seconds * 1000 + 900, created_at: at(seconds) },
  })
  if (translation) await fixture.vault.translation.create({ data: { transcript_id: row.transcript_id, translation_language: translation[0], translation_text: translation[1] } })
}

beforeEach(async () => {
  chunks_seen.length = 0
  max_in_flight = 0
  chunk_delay_ms = 0
  fixture = await create_test_vault()
  redis = create_test_redis()
  room = await fixture.vault.room.create({
    data: { room_uid, room_title: 'Plan', room_type: 'group', room_status: 'closed', room_visibility: 'private', room_max_participants: 10, user_id: 1, room_started_at: started, room_closed_at: at(1500) },
  })
  for (const [user_id, role] of [[1, 'host'], [2, 'member']] as const)
    await fixture.vault.roomMember.create({ data: { room_id: room.room_id, user_id, room_member_role: role, room_member_status: 'active' } })
  await fixture.vault.roomBrief.create({ data: { room_id: room.room_id, user_id: 1, room_brief_goal: '', room_brief_minutes: 30 } })
  for (const [position, [key, title, hints]] of ([['p1', 'Budget review', 'budget'], ['p2', 'Roadmap dates', '']] as const).entries())
    await fixture.vault.roomAgendaItem.create({
      data: { room_id: room.room_id, room_agenda_item_key: key, room_agenda_item_title: title, room_agenda_item_hints: hints, room_agenda_item_position: position, room_agenda_item_covered_span_ids: [] },
    })
  await say('SG_1', 1, 'The budget review: costs are fine.', 60)
  await say('SG_2', 2, 'Budget review approved, I will send the budget on Friday.', 120)
  await say('SG_3', 1, 'Hey Anis, did we cover the budget?', 130)
  await say('SG_4', 2, 'الميزانية واضحة', 15 * 60, 'ar-MA', ['fr-FR', 'Le budget est clair'])
  route_find.mockResolvedValue(fixture.vault as never)
})

afterEach(async () => {
  await fixture.close()
})

const send = () => redis.redis as unknown as RedisClient

describe('anis_scribe_draft', () => {
  test('chunks run two at a time (a slot stays free for Voice), merged in meeting order', async () => {
    await say('SG_5', 1, 'Roadmap dates: March for the beta.', 25 * 60)
    await say('SG_6', 2, 'Roadmap dates agreed, launch in April.', 35 * 60)
    chunk_delay_ms = 150
    const began = Date.now()

    const outcome = await anis_scribe_draft(room_uid, database, send())

    expect(outcome).toMatchObject({ status: 'draft', chunks: 4 })
    expect(max_in_flight).toBe(2)
    // Four chunks of 150 ms, two at a time: about 300 ms, not 600.
    expect(Date.now() - began).toBeLessThan(550)
    const recap = (await fixture.vault.recapDraft.findFirst())!.recap_draft_body as type_anis_recap
    expect(recap.summary.map((line) => line.span_ids[0])).toEqual(['SG_1', 'SG_4', 'SG_5', 'SG_6'])
  })

  test('one deadline for the whole draft: a chunk past it fails the run, to be retried', async () => {
    // Past the deadline a call still gets one second, then stops.
    chunk_delay_ms = 1_500
    const outcome = await anis_scribe_draft(room_uid, database, send(), { timeout_ms: 100 })
    expect(outcome).toEqual({ status: 'failed', reason: 'timeout' })
    expect(await fixture.vault.recapDraft.count()).toBe(0)
    expect((await fixture.vault.aiUsage.findMany()).map((row) => row.ai_usage_outcome)).toContain('timeout')
  })

  test('drafts the recap chunk by chunk, keeps only cited lines and roster owners', async () => {
    const outcome = await anis_scribe_draft(room_uid, database, send())

    expect(outcome).toMatchObject({ status: 'draft', room_uid, host_user_id: 1, recap_draft_version: 1, chunks: 2 })
    // Two 10-minute chunks; questions to Anis are left out; Darija is read through its French
    // translation with its own span_id.
    expect(chunks_seen.map((chunk) => chunk.spans.map((span) => span.span_id))).toEqual([['SG_1', 'SG_2'], ['SG_4']])
    expect(chunks_seen[1]!.spans[0]!.text).toBe('Le budget est clair')

    const draft = await fixture.vault.recapDraft.findFirst()
    expect(draft).toMatchObject({ recap_draft_status: 'draft', tenant_id: 'acme', agent: 'anis' })
    const recap = draft!.recap_draft_body as type_anis_recap
    expect(recap.meeting_id).toBe(room_uid)
    expect(recap.tenant_id).toBe('acme')
    expect(recap.summary).toEqual([
      { text: 'Discussed: The budget review: costs are fine.', span_ids: ['SG_1'] },
      { text: 'Discussed: Le budget est clair', span_ids: ['SG_4'] },
    ])
    // Check 6: the decision with no real span is not a decision; duplicates merge.
    expect(recap.decisions).toEqual([{ text: 'Budget approved', span_ids: ['SG_1'], status: 'proposed' }])
    expect(recap.action_items).toEqual([
      { key: 'a1', text: 'Send the budget', proposed_owner: 2, due: 'Friday', status: 'proposed', span_ids: ['SG_1'] },
      { key: 'a2', text: 'Book the room', proposed_owner: null, due: null, status: 'proposed', span_ids: ['SG_1'] },
    ])
    // From code: the Clerk's uncovered points and who spoke, joined with the roster.
    expect(recap.uncovered_goals).toEqual([{ goal_id: 'p2', title: 'Roadmap dates' }])
    expect(recap.contributors).toEqual([
      { speaker_label: 'user_1', roster_user_id: 1 },
      { speaker_label: 'user_2', roster_user_id: 2 },
    ])
    expect(JSON.stringify(recap)).not.toMatch(/sentiment|mood/)

    const proposals = await fixture.vault.actionProposal.findMany({ orderBy: { action_proposal_key: 'asc' } })
    expect(proposals.every((proposal) => proposal.tenant_id === 'acme' && proposal.agent === 'anis')).toBe(true)
    expect(proposals.map((proposal) => [proposal.action_proposal_key, proposal.action_proposal_owner_user_id, proposal.action_proposal_status])).toEqual([
      ['a1', 2, 'proposed'],
      ['a2', null, 'proposed'],
    ])
    const usage = await fixture.vault.aiUsage.findMany()
    expect(usage.map((row) => [row.ai_usage_profile, row.ai_usage_outcome])).toEqual([
      ['anis_scribe', 'drafted'],
      ['anis_scribe', 'drafted'],
    ])
    const audit = await fixture.vault.audit.findFirst({ where: { audit_action: 'anis.recap.draft' } })
    expect(audit?.audit_metadata).toMatchObject({ tenant_id: 'acme', chunks: 2, decisions: 1, action_items: 2 })
    expect(JSON.stringify(audit?.audit_metadata)).not.toContain('budget')
  })

  test('drafts once', async () => {
    await anis_scribe_draft(room_uid, database, send())
    expect(await anis_scribe_draft(room_uid, database, send())).toEqual({ status: 'exists' })
  })

  test('nothing said, no recap', async () => {
    // Only the question to Anis is left.
    await fixture.vault.translation.deleteMany()
    await fixture.vault.transcript.deleteMany({ where: { transcript_segment_id: { not: 'SG_3' } } })
    expect(await anis_scribe_draft(room_uid, database, send())).toEqual({ status: 'empty' })
  })

  test('waits behind Voice for a model slot', async () => {
    const slots = create_ai_slots(1)
    const order: string[] = []
    let release!: () => void
    const voice = slots.run(0, () => new Promise<void>((resolve) => (release = resolve)).then(() => void order.push('voice')))
    const recap = anis_scribe_draft(room_uid, database, send(), { slots }).then(() => order.push('scribe'))
    await Bun.sleep(50)
    expect(chunks_seen).toHaveLength(0)
    release()
    await Promise.all([voice, recap])
    expect(order).toEqual(['voice', 'scribe'])
  })
})

describe('create_scribe_loop', () => {
  const draft = spyOn(scribe_run, 'anis_scribe_draft')
  afterAll(() => draft.mockRestore())

  test('takes due rooms only, drafts, notifies the host and clears the queue', async () => {
    const notify = mock(async () => undefined)
    draft.mockResolvedValueOnce({ status: 'draft', room_uid, host_user_id: 1, recap_draft_version: 1, dropped: 0, chunks: 1 })
    await redis.redis.send('ZADD', [lib_scribe_due_key, '1000', room_uid])
    const loop = create_scribe_loop(database, send(), { notify })

    expect(await loop.tick(999)).toBeNull()
    expect((await loop.tick(1000))?.outcome.status).toBe('draft')
    expect(notify).toHaveBeenCalledTimes(1)
    expect(redis.zsets.get(lib_scribe_due_key)?.has(room_uid)).toBe(false)
  })

  test('waits while the model is down, however long, then drafts when it is back (book §13)', async () => {
    draft.mockResolvedValue({ status: 'failed', reason: 'error' })
    await redis.redis.send('ZADD', [lib_scribe_due_key, '0', room_uid])
    let up = false
    const loop = create_scribe_loop(database, send(), { notify: async () => undefined, model_up: async () => up })
    let now = 0
    for (let minute = 0; minute < scribe_attempts_max * 4; minute++) {
      await loop.tick(now)
      now += scribe_retry_ms
      expect(redis.zsets.get(lib_scribe_due_key)?.get(room_uid)).toBe(now)
    }
    up = true
    draft.mockResolvedValue({ status: 'draft', room_uid, host_user_id: 1, recap_draft_version: 1, dropped: 0, chunks: 1 })
    expect((await loop.tick(now))?.outcome.status).toBe('draft')
    expect(redis.zsets.get(lib_scribe_due_key)?.has(room_uid)).toBe(false)
    draft.mockReset()
  })

  test('retries a failed draft a minute later, then gives up', async () => {
    draft.mockResolvedValue({ status: 'failed', reason: 'timeout' })
    const error = spyOn(console, 'error').mockImplementation(() => undefined)
    await redis.redis.send('ZADD', [lib_scribe_due_key, '0', room_uid])
    const loop = create_scribe_loop(database, send(), { notify: async () => undefined, model_up: async () => true })

    let now = 0
    for (let attempt = 1; attempt < scribe_attempts_max; attempt++) {
      await loop.tick(now)
      expect(redis.zsets.get(lib_scribe_due_key)?.get(room_uid)).toBe(now + scribe_retry_ms)
      now += scribe_retry_ms
    }
    await loop.tick(now)
    expect(redis.zsets.get(lib_scribe_due_key)?.has(room_uid)).toBe(false)
    error.mockRestore()
    draft.mockReset()
  })
})
