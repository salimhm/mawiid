import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test'
import type { create_database_client } from '@db/client.db'
import type { Room } from '@db/generated/tenant/client.ts'
import { create_test_redis, create_test_vault } from '@db/test-vault.db'
import { lib_room_presence_join, lib_room_presence_leave } from '@lib/room-stream.lib'
import type { ToolExecuteOptions } from '@voltagent/core'
import { ai_tool_context_map } from '@agents/tools/utils'
import { ai_tool } from '@agents/tools'
import { service_anis_meeting, type anis_meeting_scope } from '@module/tenant/anis/anis-meeting.service'
import type { type_ai_profile } from '@ai/profile.ai'

const room_uid = '00000000-0000-4000-8000-000000000006'
const started = new Date('2026-12-08T10:00:00.000Z')
const at = (seconds: number) => new Date(started.getTime() + seconds * 1000)

let fixture: Awaited<ReturnType<typeof create_test_vault>>
let scope: anis_meeting_scope
let room: Room

async function say(id: string, user_id: number, text: string, seconds: number, translation?: string) {
  const row = await fixture.vault.transcript.create({
    data: {
      room_id: room.room_id,
      user_id,
      transcript_segment_id: id,
      transcript_language: 'fr-FR',
      transcript_text: text,
      transcript_started_ms: seconds * 1000,
      transcript_ended_ms: seconds * 1000 + 1000,
      created_at: at(seconds),
    },
  })
  if (translation)
    await fixture.vault.translation.create({ data: { transcript_id: row.transcript_id, translation_language: 'en-US', translation_text: translation } })
}

beforeEach(async () => {
  fixture = await create_test_vault()
  room = await fixture.vault.room.create({
    data: { room_uid, room_title: 'Plan', room_type: 'group', room_status: 'live', room_visibility: 'private', room_max_participants: 10, user_id: 1, room_started_at: started },
  })
  for (const [user_id, role] of [[1, 'host'], [2, 'member']] as const)
    await fixture.vault.roomMember.create({ data: { room_id: room.room_id, user_id, room_member_role: role, room_member_status: 'active' } })
  await fixture.vault.roomBrief.create({ data: { room_id: room.room_id, user_id: 1, room_brief_goal: 'Close Q1', room_brief_minutes: 30 } })
  for (const [position, [key, title, critical]] of ([['p1', 'Budget review', true], ['p2', 'Roadmap dates', false]] as const).entries())
    await fixture.vault.roomAgendaItem.create({
      data: {
        room_id: room.room_id,
        room_agenda_item_key: key,
        room_agenda_item_title: title,
        room_agenda_item_critical: critical,
        room_agenda_item_position: position,
        room_agenda_item_state: key === 'p1' ? 'covered' : 'open',
        room_agenda_item_covered_span_ids: key === 'p1' ? ['SG_1'] : [],
      },
    })
  await say('SG_1', 1, 'On commence par le budget, les coûts ont augmenté.', 60, 'We start with the budget, costs went up.')
  await say('SG_2', 2, 'La feuille de route reste en mars.', 300)
  await say('SG_3', 1, 'Anis, on a parlé du budget ?', 400)
  const main_db = {
    user: {
      findMany: mock(async () => [
        { user_id: 1, user_first_name: 'Sara', user_last_name: 'Alaoui' },
        { user_id: 2, user_first_name: 'Omar', user_last_name: 'Bennani' },
      ]),
    },
  }
  scope = { vault: fixture.vault as never, room, database: { main_db } as unknown as ReturnType<typeof create_database_client> }
})

afterEach(async () => {
  await fixture.close()
})

describe('service_anis_meeting', () => {
  test('agenda and goals carry the Clerk state and ids to cite', async () => {
    expect((await service_anis_meeting.agenda(scope)).items).toEqual([
      { item_id: 'p1', title: 'Budget review', hints: '', critical: true, state: 'covered', covered_span_ids: ['SG_1'] },
      { item_id: 'p2', title: 'Roadmap dates', hints: '', critical: false, state: 'open', covered_span_ids: [] },
    ])
    expect((await service_anis_meeting.goals(scope)).goals).toEqual([{ goal_id: 'p1', title: 'Budget review', critical: true, state: 'covered' }])
    expect(await service_anis_meeting.briefing(scope)).toEqual({ goal: 'Close Q1', planned_minutes: 30, has_brief: true })
  })

  test('the clock is the server clock', async () => {
    expect(await service_anis_meeting.clock(scope, at(26 * 60))).toEqual({
      started_at: started.toISOString(),
      elapsed_minutes: 26,
      planned_minutes: 30,
      minutes_left: 4,
      closed: false,
    })
  })

  test('search finds phrases through their translation, skips questions to Anis, cites span ids', async () => {
    const { spans } = await service_anis_meeting.search_transcript(scope, { query: 'budget costs' })
    expect(spans.map((span) => span.span_id)).toEqual(['SG_1'])
    expect(spans[0]).toMatchObject({ user_id: 1, speaker_label: 'user_1', at_seconds: 60, translations: { 'en-US': 'We start with the budget, costs went up.' } })
  })

  test('search by time window, and a bounded limit', async () => {
    // No content words (only "zz"): the latest phrases of the window.
    const { spans } = await service_anis_meeting.search_transcript(scope, { query: 'zz', from_ms: 200_000, to_ms: 350_000 })
    expect(spans.map((span) => span.span_id)).toEqual(['SG_2'])
    expect((await service_anis_meeting.search_transcript(scope, { query: 'budget', from_ms: 200_000 })).spans).toEqual([])
    const window = await service_anis_meeting.search_transcript(scope, { query: 'feuille route', from_ms: 200_000 })
    expect(window.spans.map((span) => span.span_id)).toEqual(['SG_2'])
  })

  test("a question's searches share one read of the transcript", async () => {
    let reads = 0
    const vault = { transcript: { findMany: (args: never) => (reads++, fixture.vault.transcript.findMany(args)) }, anisQuestion: fixture.vault.anisQuestion }
    const counted = { ...scope, vault: vault as never }
    const [matched, latest] = await Promise.all([
      service_anis_meeting.search_transcript(counted, { query: 'budget' }),
      service_anis_meeting.search_transcript(counted, { query: '' }),
    ])
    expect(reads).toBe(1)
    expect(matched.spans.length).toBeGreaterThan(0)
    expect(latest.spans.length).toBeGreaterThan(0)
  })

  test('a question spoken to Anis is not a phrase of the meeting', async () => {
    const before = (await service_anis_meeting.search_transcript({ ...scope }, { query: '' })).spans
    const { span_id, user_id } = before[0]!
    await fixture.vault.anisQuestion.create({ data: { anis_question_uid: crypto.randomUUID(), room_id: scope.room.room_id, user_id, anis_question_text: 'x', anis_question_span_ids: [span_id] } })
    const after = (await service_anis_meeting.search_transcript({ ...scope }, { query: '' })).spans
    expect(after.map((span) => span.span_id)).toEqual(before.slice(1).map((span) => span.span_id))
    await fixture.vault.anisQuestion.deleteMany()
  })

  test('roster from the room members and their names', async () => {
    expect((await service_anis_meeting.roster(scope)).people.map((person) => [person.user_id, person.display_name, person.role])).toEqual([
      [1, 'Sara Alaoui', 'host'],
      [2, 'Omar Bennani', 'member'],
    ])
    // Presence unknown without Redis: not guessed.
    expect((await service_anis_meeting.roster(scope)).people.map((person) => person.in_room)).toEqual([null, null])
  })

  test('in_room follows LiveKit joins and leaves, one entry per tab (guideline §8.2)', async () => {
    const { redis } = create_test_redis()
    const present = async () =>
      (await service_anis_meeting.roster({ ...scope, redis: redis as never })).people.map((person) => [person.user_id, person.in_room])
    await lib_room_presence_join(redis as never, room_uid, 'PA_sara', 1)
    await lib_room_presence_join(redis as never, room_uid, 'PA_omar_1', 2)
    await lib_room_presence_join(redis as never, room_uid, 'PA_omar_2', 2)
    expect(await present()).toEqual([[1, true], [2, true]])

    await lib_room_presence_leave(redis as never, room_uid, 'PA_omar_1')
    expect(await present()).toEqual([[1, true], [2, true]]) // still in his second tab
    await lib_room_presence_leave(redis as never, room_uid, 'PA_omar_2')
    expect(await present()).toEqual([[1, true], [2, false]])
  })
})

describe('meeting tools', () => {
  const options = (profile: type_ai_profile) => ({ context: ai_tool_context_map({ profile, user_id: 2, scope }) }) as unknown as ToolExecuteOptions
  const run = (name: keyof typeof ai_tool, input: unknown, profile: type_ai_profile = 'anis_voice') =>
    (ai_tool[name]!.execute as (input: unknown, options: ToolExecuteOptions) => Promise<unknown>)(input, options(profile))

  test('run for their profile and are audited with ids only', async () => {
    const result = (await run('meeting_get_clock', {})) as { planned_minutes: number }
    expect(result.planned_minutes).toBe(30)
    const audit = await fixture.vault.audit.findFirst({ where: { audit_action: 'ai.tool.call' } })
    expect(audit?.audit_metadata).toEqual({ room_uid, tenant_id: 'test-tenant', agent: 'anis', profile: 'anis_voice', tool: 'meeting_get_clock', allowed: true })
    expect(audit?.audit_hash).toMatch(/^[0-9a-f]{64}$/)
    expect(audit?.user_id).toBe(2)
  })

  test('a profile without the tool is denied, and the denial is audited', async () => {
    expect(await run('meeting_search_transcript', { query: 'budget' }, 'adel_explainer')).toEqual({ success: false, error: 'tool-denied' })
    const audit = await fixture.vault.audit.findFirst({ where: { audit_action: 'ai.tool.denied' } })
    expect(audit?.audit_metadata).toMatchObject({ profile: 'adel_explainer', tool: 'meeting_search_transcript', allowed: false })
  })

  test('without the platform context nothing is read', async () => {
    const execute = ai_tool.meeting_get_agenda!.execute as (input: unknown, options: unknown) => Promise<unknown>
    expect(await execute({}, {})).toEqual({ success: false, error: 'no-context' })
  })
})
