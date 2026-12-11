import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import type { RedisClient } from 'bun'
import type { create_database_client } from '@db/client.db'
import type { Room, RoomMember } from '@db/generated/tenant/client.ts'
import { create_test_redis, create_test_vault } from '@db/test-vault.db'
import { lib_error } from '@lib/error.lib'
import { lib_azimuth_alive_key, lib_room_stream_active_key } from '@lib/room-stream.lib'
import { service_room } from '@module/main/participants/room.service'
import { service_azimuth } from '@module/tenant/azimuth/azimuth.service'

const authorize = spyOn(service_room, 'authorize')
afterAll(() => authorize.mockRestore())

const room_uid = '00000000-0000-4000-8000-000000000021'
const database = { main_db: { user: { findFirst: async () => ({ user_language: 'en' }) } } } as unknown as ReturnType<typeof create_database_client>
const asker = { user_id: 1 }
const other = { user_id: 2 }

let fixture: Awaited<ReturnType<typeof create_test_vault>>
let room: Room
let redis: ReturnType<typeof create_test_redis>

beforeEach(async () => {
  fixture = await create_test_vault()
  redis = create_test_redis()
  room = await fixture.vault.room.create({
    data: { room_uid, room_title: 'Review', room_type: 'group', room_status: 'live', room_visibility: 'private', room_max_participants: 10, user_id: 1 },
  })
  const members: Record<number, RoomMember> = {}
  for (const [user_id, role] of [[1, 'host'], [2, 'member']] as const)
    members[user_id] = await fixture.vault.roomMember.create({ data: { room_id: room.room_id, user_id, room_member_role: role, room_member_status: 'active' } })
  authorize.mockImplementation((async (_uid: string, payload: { user_id: number }) => ({
    vault: fixture.vault,
    room: (await fixture.vault.room.findFirst({ where: { room_id: room.room_id } }))!,
    member: members[payload.user_id]!,
  })) as never)
})

afterEach(async () => {
  await fixture.close()
})

const client = () => redis.redis as unknown as RedisClient
const alive = () => redis.redis.send('SET', [lib_azimuth_alive_key, 'agents-1'])

describe('service_azimuth.ask', () => {
  test('503 when Azimuth is not running', async () => {
    await expect(service_azimuth.ask({ room_uid, question: 'combien de ventes au T3 ?' }, asker, database, client())).rejects.toBe(lib_error.agents_unavailable)
  })

  test('saves the question as pending, in its language, and queues it with ids only', async () => {
    await alive()
    const result = await service_azimuth.ask({ room_uid, question: ' combien de ventes à Casablanca au T3 ? ' }, asker, database, client())
    expect(result.data).toMatchObject({ status: 'pending', language: 'fr', answer: null, answered_at: null })
    const saved = await fixture.vault.azimuthQuery.findFirstOrThrow({ where: { azimuth_query_uid: result.data.azimuth_query_uid } })
    expect(saved).toMatchObject({ user_id: 1, tenant_id: process.env.MAWIID_TENANT_ID, agent: 'azimuth', azimuth_query_question: 'combien de ventes à Casablanca au T3 ?' })
    const xadd = redis.calls.find(([command]) => command === 'XADD')!
    expect(xadd[1][0]).toBe(`room:${room_uid}:events`)
    expect(xadd[1][6]).toBe('azimuth.question')
    expect(JSON.parse(xadd[1][8]!)).toEqual({ room_uid, azimuth_query_uid: result.data.azimuth_query_uid, user_id: 1 })
    expect(xadd[1].join(' ')).not.toContain('Casablanca')
    expect(redis.sets.get(lib_room_stream_active_key)?.has(room_uid)).toBe(true)
  })

  test('one question every 3 s per person', async () => {
    await alive()
    await service_azimuth.ask({ room_uid, question: 'how much did we sell?' }, asker, database, client())
    await expect(service_azimuth.ask({ room_uid, question: 'and in Rabat?' }, asker, database, client())).rejects.toBe(lib_error.too_many_requests)
    expect((await service_azimuth.ask({ room_uid, question: 'how much did we sell?' }, other, database, client())).data.status).toBe('pending')
  })

  test('a spoken question must be your own phrase; its language is kept', async () => {
    await alive()
    await fixture.vault.transcript.create({
      data: { room_id: room.room_id, user_id: 2, transcript_segment_id: 'SG_9', transcript_language: 'ar-MA', transcript_text: 'أزيموت شحال المبيعات؟', transcript_started_ms: 0, transcript_ended_ms: 900 },
    })
    await expect(service_azimuth.ask({ room_uid, question: 'شحال المبيعات؟', transcript_segment_id: 'SG_9' }, asker, database, client())).rejects.toBe(lib_error.not_found)
    const own = await service_azimuth.ask({ room_uid, question: 'شحال المبيعات؟', transcript_segment_id: 'SG_9' }, other, database, client())
    expect(own.data.language).toBe('ar')
    expect((await fixture.vault.azimuthQuery.findFirstOrThrow({ where: { azimuth_query_uid: own.data.azimuth_query_uid } })).transcript_segment_id).toBe('SG_9')
  })

  test('refused once the room is closed', async () => {
    await alive()
    await fixture.vault.room.update({ where: { room_id: room.room_id }, data: { room_status: 'closed' } })
    await expect(service_azimuth.ask({ room_uid, question: 'combien ?' }, asker, database, client())).rejects.toBe(lib_error.room_closed)
  })
})

describe('service_azimuth.ask_find', () => {
  test('only the asker reads the answer', async () => {
    await alive()
    const asked = await service_azimuth.ask({ room_uid, question: 'how much did we sell?' }, asker, database, client())
    const query = { room_uid, azimuth_query_uid: asked.data.azimuth_query_uid }
    expect((await service_azimuth.ask_find(query, asker, database, client())).data.azimuth_query_uid).toBe(asked.data.azimuth_query_uid)
    await expect(service_azimuth.ask_find(query, other, database, client())).rejects.toBe(lib_error.not_found)
  })
})
