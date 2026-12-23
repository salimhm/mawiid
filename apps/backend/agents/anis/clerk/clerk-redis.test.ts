import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { RedisClient } from 'bun'
import type { create_database_client } from '@db/client.db'
import { create_test_vault } from '@db/test-vault.db'
import { lib_room_stream_active_key, lib_room_stream_append, lib_room_stream_key } from '@lib/room-stream.lib'
import { room_stream_event } from '@contracts/room'
import { service_room_route } from '@module/main/participants/room-route.service'
import { create_clerk_loop } from '@agents/anis/clerk/clerk-loop.ai'

// End to end against a real Redis (streams, consumer group, lock) and a real SQLite vault.
// Runs only with a disposable Redis database, for example:
//   MAWIID_TEST_REDIS_URL=redis://localhost:6379/15 bun test agents/anis/clerk/clerk-redis.test.ts
const url = process.env.MAWIID_TEST_REDIS_URL

describe.skipIf(!url)('Clerk on a real Redis', () => {
  const room_uid = crypto.randomUUID()
  const database = {} as ReturnType<typeof create_database_client>
  const started = new Date(Date.now() - 26 * 60 * 1000)
  let redis: RedisClient
  let fixture: Awaited<ReturnType<typeof create_test_vault>>
  const route_find = spyOn(service_room_route, 'find')

  beforeAll(async () => {
    redis = new RedisClient(url!)
    fixture = await create_test_vault()
    route_find.mockResolvedValue(fixture.vault as never)
    const room = await fixture.vault.room.create({
      data: { room_uid, room_title: 'E2E', room_type: 'group', room_status: 'live', room_visibility: 'private', room_max_participants: 10, user_id: 1, room_started_at: started },
    })
    await fixture.vault.roomMember.create({ data: { room_id: room.room_id, user_id: 1, room_member_role: 'host', room_member_status: 'active' } })
    await fixture.vault.roomBrief.create({ data: { room_id: room.room_id, user_id: 1, room_brief_goal: '', room_brief_minutes: 30 } })
    for (const [position, title] of ['Budget review', 'Roadmap dates'].entries())
      await fixture.vault.roomAgendaItem.create({
        data: {
          room_id: room.room_id,
          room_agenda_item_key: `p${position}`,
          room_agenda_item_title: title,
          room_agenda_item_hints: position === 0 ? 'budget' : '',
          room_agenda_item_critical: position === 1,
          room_agenda_item_position: position,
          room_agenda_item_covered_span_ids: [],
        },
      })
    for (const [index, [user_id, text]] of ([[1, 'The budget review first'], [2, 'Budget review: costs are fine']] as const).entries()) {
      const row = await fixture.vault.transcript.create({
        data: {
          room_id: room.room_id,
          user_id,
          transcript_segment_id: `SG_${index}`,
          transcript_language: 'en-US',
          transcript_text: text,
          transcript_started_ms: index * 1000,
          transcript_ended_ms: index * 1000 + 500,
        },
      })
      await lib_room_stream_append(redis, room_uid, [
        {
          type: room_stream_event.transcript_segment,
          data: {
            room_uid,
            transcript_id: row.transcript_id,
            transcript_segment_id: row.transcript_segment_id,
            user_id,
            transcript_language: 'en-US',
            transcript_started_ms: index * 1000,
            transcript_ended_ms: index * 1000 + 500,
          },
        },
      ])
    }
  })

  afterAll(async () => {
    route_find.mockRestore()
    await redis.send('DEL', [lib_room_stream_key(room_uid), `anis:clerk:lock:${room_uid}`])
    await redis.send('SREM', [lib_room_stream_active_key, room_uid])
    redis.close()
    await fixture.close()
  })

  test('reads the stream, marks the points, alerts the host once, then lets the sealed room go', async () => {
    const loop = create_clerk_loop(database, redis, { consumer: 'e2e' })
    await loop.tick()

    const items = await fixture.vault.roomAgendaItem.findMany({ orderBy: { room_agenda_item_position: 'asc' } })
    expect(items.map((item) => [item.room_agenda_item_state, item.room_agenda_item_covered_span_ids])).toEqual([
      ['covered', ['SG_0', 'SG_1']],
      ['open', []],
    ])
    expect((await fixture.vault.anisAlert.findMany()).map((alert) => alert.anis_alert_kind)).toEqual(['goal_open'])

    // Every entry was read and acknowledged by the anis group.
    const pending = (await redis.send('XPENDING', [lib_room_stream_key(room_uid), 'anis'])) as unknown[]
    expect(Number(pending[0])).toBe(0)

    const sealed_at = new Date(Date.now() - 1000)
    await lib_room_stream_append(redis, room_uid, [
      {
        type: room_stream_event.room_closed,
        data: { room_uid, room_close_reason: 'empty', room_closed_at: sealed_at.toISOString(), transcript_sealed_at: sealed_at.toISOString() },
      },
    ])
    await loop.tick()
    expect(await redis.send('SISMEMBER', [lib_room_stream_active_key, room_uid])).toBeFalsy()
    expect(await fixture.vault.anisAlert.count()).toBe(1)
  })
})
