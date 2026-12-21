import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import type { RedisClient } from 'bun'
import type { create_database_client } from '@db/client.db'
import type { Room, RoomMember } from '@db/generated/tenant/client.ts'
import { create_test_redis, create_test_vault } from '@db/test-vault.db'
import { lib_error } from '@lib/error.lib'
import { lib_agents_alive_key, lib_room_stream_active_key } from '@lib/room-stream.lib'
import { service_room } from '@module/main/participants/room.service'
import { service_anis } from '@module/tenant/anis/anis.service'

const authorize = spyOn(service_room, 'authorize')
afterAll(() => authorize.mockRestore())

const room_uid = '00000000-0000-4000-8000-000000000001'
const database = {} as ReturnType<typeof create_database_client>
const host = { user_id: 1 }
const member_payload = { user_id: 2 }

let fixture: Awaited<ReturnType<typeof create_test_vault>>
let room: Room
let redis: ReturnType<typeof create_test_redis>

beforeEach(async () => {
  fixture = await create_test_vault()
  redis = create_test_redis()
  room = await fixture.vault.room.create({
    data: { room_uid, room_title: 'Planning', room_type: 'group', room_status: 'live', room_visibility: 'private', room_max_participants: 10, user_id: 1 },
  })
  const members: Record<number, RoomMember> = {}
  for (const [user_id, role] of [[1, 'host'], [2, 'member']] as const)
    members[user_id] = await fixture.vault.roomMember.create({
      data: { room_id: room.room_id, user_id, room_member_role: role, room_member_status: 'active' },
    })
  authorize.mockImplementation((async (_uid: string, payload: { user_id: number }) => ({
    vault: fixture.vault,
    room: (await fixture.vault.room.findFirst({ where: { room_id: room.room_id } }))!,
    member: members[payload.user_id]!,
  })) as never)
})

afterEach(async () => {
  await fixture.close()
})

const item = (key: string, title: string, extra: Record<string, unknown> = {}) => ({
  room_agenda_item_key: key,
  room_agenda_item_title: title,
  ...extra,
})

describe('service_anis.brief_update', () => {
  test('saves the brief in the vault, in order, and starts following the room', async () => {
    const result = await service_anis.brief_update(
      {
        room_uid,
        room_brief_goal: ' Close Q1 ',
        room_brief_minutes: 30,
        items: [item('p1', 'Budget', { room_agenda_item_critical: true, room_agenda_item_hints: 'costs' }), item('p2', 'Hiring')],
      },
      host,
      database,
      redis.redis as unknown as RedisClient,
    )
    expect(result.data).toMatchObject({ room_uid, room_brief_goal: 'Close Q1', room_brief_minutes: 30, room_brief_version: 1 })
    expect(result.data.items.map((entry) => [entry.room_agenda_item_key, entry.room_agenda_item_position, entry.room_agenda_item_state])).toEqual([
      ['p1', 0, 'open'],
      ['p2', 1, 'open'],
    ])
    expect(result.data.items[0]).toMatchObject({ room_agenda_item_critical: true, room_agenda_item_hints: 'costs', room_agenda_item_covered_span_ids: [] })
    expect(redis.sets.get(lib_room_stream_active_key)?.has(room_uid)).toBe(true)
    const audit = await fixture.vault.audit.findFirst({ where: { audit_action: 'anis.brief.update' } })
    expect(audit?.audit_metadata).toMatchObject({ room_brief_version: 1, items: 2 })
    expect(JSON.stringify(audit?.audit_metadata)).not.toContain('Budget')
  })

  test('an edit keeps the Clerk state of kept points and removes the others', async () => {
    const send = redis.redis as unknown as RedisClient
    await service_anis.brief_update({ room_uid, room_brief_minutes: 30, items: [item('p1', 'Budget'), item('p2', 'Hiring')] }, host, database, send)
    await fixture.vault.roomAgendaItem.updateMany({
      where: { room_agenda_item_key: 'p1' },
      data: { room_agenda_item_state: 'covered', room_agenda_item_hits: 3, room_agenda_item_covered_span_ids: ['s1'] },
    })

    const result = await service_anis.brief_update(
      { room_uid, room_brief_minutes: 45, items: [item('p3', 'Roadmap'), item('p1', 'Budget review')] },
      host,
      database,
      send,
    )

    expect(result.data.room_brief_version).toBe(2)
    expect(result.data.room_brief_minutes).toBe(45)
    expect(result.data.items.map((entry) => [entry.room_agenda_item_key, entry.room_agenda_item_title, entry.room_agenda_item_state])).toEqual([
      ['p3', 'Roadmap', 'open'],
      ['p1', 'Budget review', 'covered'],
    ])
    const removed = await fixture.vault.roomAgendaItem.findFirst({ where: { room_agenda_item_key: 'p2' } })
    expect(removed?.deleted_at).not.toBeNull()

    // A removed point that comes back is live again.
    const again = await service_anis.brief_update({ room_uid, room_brief_minutes: 45, items: [item('p2', 'Hiring')] }, host, database, send)
    expect(again.data.items.map((entry) => entry.room_agenda_item_key)).toEqual(['p2'])
  })

  test('only the host writes the brief', async () => {
    await expect(
      service_anis.brief_update({ room_uid, room_brief_minutes: 30, items: [] }, member_payload, database, redis.redis as unknown as RedisClient),
    ).rejects.toBe(lib_error.forbidden)
  })

  test('refused once the room is closed', async () => {
    await fixture.vault.room.update({ where: { room_id: room.room_id }, data: { room_status: 'closed', room_closed_at: new Date() } })
    await expect(
      service_anis.brief_update({ room_uid, room_brief_minutes: 30, items: [] }, host, database, redis.redis as unknown as RedisClient),
    ).rejects.toBe(lib_error.room_closed)
  })

  test('refuses two points with the same key', async () => {
    await expect(
      service_anis.brief_update(
        { room_uid, room_brief_minutes: 30, items: [item('p1', 'A'), item('p1', 'B')] },
        host,
        database,
        redis.redis as unknown as RedisClient,
      ),
    ).rejects.toBe(lib_error.bad_request)
  })
})

describe('service_anis alerts', () => {
  test('every member sees the saved goal cards', async () => {
    const send = redis.redis as unknown as RedisClient
    await service_anis.brief_update({ room_uid, room_brief_minutes: 30, items: [item('p1', 'Budget')] }, host, database, send)
    await fixture.vault.anisAlert.create({
      data: {
        room_id: room.room_id,
        anis_alert_kind: 'goal_open',
        anis_alert_severity: 'alert',
        anis_alert_title: '5 minutes left',
        anis_alert_text: 'Still open: “Budget”.',
        anis_alert_item_keys: ['p1'],
        anis_alert_minutes_left: 5,
        recipient_user_id: 1,
      },
    })

    const for_host = await service_anis.brief_find({ room_uid }, host, database, send)
    expect(for_host.data?.alerts).toEqual([
      expect.objectContaining({ kind: 'goal_open', severity: 'alert', title: '5 minutes left', item_keys: ['p1'], minutes_left: 5 }),
    ])
    const for_member = await service_anis.brief_find({ room_uid }, member_payload, database, send)
    expect(for_member.data?.alerts).toEqual(for_host.data!.alerts)
  })
})

describe('service_anis.brief_find', () => {
  test('null before the host writes one, then the brief for every member', async () => {
    const send = redis.redis as unknown as RedisClient
    expect((await service_anis.brief_find({ room_uid }, member_payload, database, send)).data).toBeNull()
    await service_anis.brief_update({ room_uid, room_brief_minutes: 30, items: [item('p1', 'Budget')] }, host, database, send)
    const found = await service_anis.brief_find({ room_uid }, member_payload, database, send)
    expect(found.data?.items.map((entry) => entry.room_agenda_item_title)).toEqual(['Budget'])
  })
})

describe('service_anis.ask', () => {
  const send = () => redis.redis as unknown as RedisClient
  const alive = () => redis.redis.send('SET', [lib_agents_alive_key, 'agents-1'])

  test('saves the question and queues its id on the room stream, not its text', async () => {
    await alive()
    const result = await service_anis.ask({ room_uid, question: '  Did we cover the budget? ' }, member_payload, database, send())

    expect(result.data).toMatchObject({ status: 'pending', answer: null })
    const saved = await fixture.vault.anisQuestion.findFirst({ where: { anis_question_uid: result.data.anis_question_uid } })
    expect(saved).toMatchObject({ user_id: 2, anis_question_text: 'Did we cover the budget?', anis_question_status: 'pending' })
    const xadd = redis.calls.find(([command]) => command === 'XADD')!
    expect(xadd[1][0]).toBe(`room:${room_uid}:events`)
    expect(xadd[1][6]).toBe('anis.question')
    expect(JSON.parse(xadd[1][8]!)).toEqual({ room_uid, anis_question_uid: result.data.anis_question_uid, user_id: 2 })
    expect(xadd[1].join(' ')).not.toContain('budget')
  })

  test('503 at once when Anis Voice is not running', async () => {
    await expect(service_anis.ask({ room_uid, question: 'Time left?' }, member_payload, database, send())).rejects.toBe(lib_error.agents_unavailable)
  })

  test('one question every few seconds per person', async () => {
    await alive()
    await service_anis.ask({ room_uid, question: 'Time left?' }, member_payload, database, send())
    await expect(service_anis.ask({ room_uid, question: 'And now?' }, member_payload, database, send())).rejects.toBe(lib_error.too_many_requests)
    await service_anis.ask({ room_uid, question: 'Time left?' }, host, database, send())
  })

  test('refused once the room is closed', async () => {
    await alive()
    await fixture.vault.room.update({ where: { room_id: room.room_id }, data: { room_status: 'closed', room_closed_at: new Date() } })
    await expect(service_anis.ask({ room_uid, question: 'Time left?' }, member_payload, database, send())).rejects.toBe(lib_error.room_closed)
  })

  test('only the asker reads the answer', async () => {
    await alive()
    const asked = await service_anis.ask({ room_uid, question: 'Time left?' }, member_payload, database, send())
    const uid = asked.data.anis_question_uid
    const answer = { answer: 'Four minutes.', span_ids: [], covered: [], uncovered: [], not_sure: [] }
    await fixture.vault.anisQuestion.updateMany({ where: { anis_question_uid: uid }, data: { anis_question_status: 'answered', anis_question_answer: answer, answered_at: new Date() } })

    const found = await service_anis.ask_find({ room_uid, anis_question_uid: uid }, member_payload, database, send())
    expect(found.data).toMatchObject({ status: 'answered', answer })
    await expect(service_anis.ask_find({ room_uid, anis_question_uid: uid }, host, database, send())).rejects.toBe(lib_error.not_found)
  })
})

describe('the cue and the phrase behind a covered point', () => {
  test('GET /anis/brief gives them, from the translation when the cue is there', async () => {
    const send = redis.redis as unknown as RedisClient
    const items = [item('p1', 'Bridge of +75', { room_agenda_item_hints: 'bridge, 75' }), item('p2', 'FX', { room_agenda_item_hints: 'couverture' }), item('p3', 'Venue')]
    await service_anis.brief_update({ room_uid, room_brief_minutes: 30, items }, host, database, send)
    const say = async (id: string, transcript_text: string, translation_text?: string) => {
      const row = await fixture.vault.transcript.create({ data: { room_id: room.room_id, user_id: 1, transcript_segment_id: id, transcript_language: 'ar-MA', transcript_text, transcript_started_ms: 0, transcript_ended_ms: 1 } })
      if (translation_text) await fixture.vault.translation.create({ data: { transcript_id: row.transcript_id, translation_language: 'fr-FR', translation_text } })
    }
    await say('SG_a', 'On reste à 75.')
    await say('SG_b', 'التغطية واضحة', 'La couverture est claire')
    for (const [key, id] of [['p1', 'SG_a'], ['p2', 'SG_b']] as const)
      await fixture.vault.roomAgendaItem.updateMany({ where: { room_agenda_item_key: key }, data: { room_agenda_item_state: 'covered', room_agenda_item_covered_span_ids: [id] } })
    expect((await service_anis.brief_find({ room_uid }, host, database, send)).data?.evidence).toEqual([
      { item_key: 'p1', span_id: 'SG_a', cue: '75', text: 'On reste à 75.' },
      { item_key: 'p2', span_id: 'SG_b', cue: 'couverture', text: 'La couverture est claire' },
    ])
  })
})
