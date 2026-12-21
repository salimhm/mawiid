import { afterAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import type { RedisClient } from 'bun'
import type { create_database_client } from '@db/client.db'
import { create_test_redis } from '@db/test-vault.db'
import { lib_room_stream_active_key } from '@lib/room-stream.lib'
import { ai_stream, ai_stream_parse, type ai_stream_entry } from '@ai/stream.ai'
import { clerk_cache_clear, clerk_room } from '@agents/anis/clerk/clerk-room.ai'
import { clerk_tick_ms, create_clerk_loop } from '@agents/anis/clerk/clerk-loop.ai'

const ensure_group = spyOn(ai_stream, 'ensure_group').mockResolvedValue(undefined)
const read = spyOn(ai_stream, 'read')
const ack = spyOn(ai_stream, 'ack').mockResolvedValue(undefined)
const run = spyOn(clerk_room, 'run')
afterAll(() => [ensure_group, read, ack, run].forEach((spy) => spy.mockRestore()))

const room_uid = '00000000-0000-4000-8000-000000000003'
const database = {} as ReturnType<typeof create_database_client>
const segment = (id: string): ai_stream_entry => ({ id, type: 'transcript.segment', data: { transcript_segment_id: id } })

let redis: ReturnType<typeof create_test_redis>
let loop: ReturnType<typeof create_clerk_loop>

beforeEach(async () => {
  clerk_cache_clear()
  ;[ensure_group, read, ack, run].forEach((spy) => spy.mockClear())
  read.mockResolvedValue([])
  run.mockResolvedValue({ ran: true, transcript_sealed_at: null, host_user_id: 1, changed_items: 0, items: [], alerts: [], private: [] })
  redis = create_test_redis()
  await redis.redis.send('SADD', [lib_room_stream_active_key, room_uid])
  loop = create_clerk_loop(database, redis.redis as unknown as RedisClient, { consumer: 'test' })
})

describe('ai_stream_parse', () => {
  const fields = ['type', 'transcript.segment', 'data', '{"transcript_segment_id":"SG_1"}']

  test('reads the map Bun returns and the RESP2 array', () => {
    const expected = [{ id: '1-0', type: 'transcript.segment', data: { transcript_segment_id: 'SG_1' } }]
    expect(ai_stream_parse({ 'room:x:events': [['1-0', fields]] })).toEqual(expected)
    expect(ai_stream_parse([['room:x:events', [['1-0', fields]]]])).toEqual(expected)
  })

  test('nothing new, or a bad entry', () => {
    expect(ai_stream_parse(null)).toEqual([])
    expect(ai_stream_parse({ k: [['2-0', ['type', 'x', 'data', 'not json']]] })).toEqual([{ id: '2-0', type: 'x', data: {} }])
  })
})

describe('create_clerk_loop', () => {
  test('runs on the first pass, then on new phrases, and acknowledges them', async () => {
    await loop.tick(0)
    expect(run).toHaveBeenCalledTimes(1)
    expect(ensure_group).toHaveBeenCalledTimes(1)

    await loop.tick(1000)
    expect(run).toHaveBeenCalledTimes(1)

    read.mockResolvedValueOnce([segment('1-0'), segment('2-0')])
    await loop.tick(2000)
    expect(run).toHaveBeenCalledTimes(2)
    expect(ack).toHaveBeenLastCalledWith(expect.anything(), room_uid, 'anis', ['1-0', '2-0'])
    expect(ensure_group).toHaveBeenCalledTimes(1)
  })

  test('checks the time every 15 s without new phrases', async () => {
    await loop.tick(0)
    await loop.tick(clerk_tick_ms - 1)
    expect(run).toHaveBeenCalledTimes(1)
    await loop.tick(clerk_tick_ms)
    expect(run).toHaveBeenCalledTimes(2)
  })

  test('tries again next pass when another run held the room', async () => {
    run.mockResolvedValueOnce({ ran: false, reason: 'locked' })
    await loop.tick(0)
    await loop.tick(1000)
    expect(run).toHaveBeenCalledTimes(2)
  })

  test('follows a closed room until its transcript is sealed, then lets it go', async () => {
    const sealed_at = 20_000
    await loop.tick(0)
    read.mockResolvedValueOnce([
      { id: '3-0', type: 'room.closed', data: { transcript_sealed_at: new Date(sealed_at).toISOString() } },
    ])
    await loop.tick(5_000)
    expect(redis.sets.get(lib_room_stream_active_key)?.has(room_uid)).toBe(true)

    await loop.tick(sealed_at)
    expect(run).toHaveBeenCalledTimes(3)
    expect(redis.sets.get(lib_room_stream_active_key)?.has(room_uid)).toBe(false)
    expect(loop.rooms.has(room_uid)).toBe(false)
  })

  test('emits room.sealed once after the final run, without following the room again', async () => {
    const sealed_at = 20_000
    read.mockResolvedValueOnce([{ id: '3-0', type: 'room.closed', data: { transcript_sealed_at: new Date(sealed_at).toISOString() } }])
    await loop.tick(5_000)
    expect(redis.calls.filter(([command]) => command === 'XADD')).toHaveLength(0)

    await loop.tick(sealed_at)
    const added = redis.calls.filter(([command]) => command === 'XADD')
    expect(added).toHaveLength(1)
    expect(added[0]![1]).toContain('room.sealed')
    expect(JSON.parse(added[0]![1].at(-1)!)).toEqual({ room_uid, transcript_sealed_at: new Date(sealed_at).toISOString() })
    expect(redis.sets.get(lib_room_stream_active_key)?.has(room_uid)).toBe(false)

    // Another process (or a restart) that sees the seal again does not emit it twice.
    await redis.redis.send('SADD', [lib_room_stream_active_key, room_uid])
    const again = create_clerk_loop(database, redis.redis as unknown as RedisClient, { consumer: 'other' })
    read.mockResolvedValueOnce([{ id: '5-0', type: 'room.sealed', data: { transcript_sealed_at: new Date(sealed_at).toISOString() } }])
    await again.tick(sealed_at + 1000)
    expect(redis.calls.filter(([command]) => command === 'XADD')).toHaveLength(1)
    expect(redis.sets.get(lib_room_stream_active_key)?.has(room_uid)).toBe(false)
  })

  test('after a restart that lost room.closed, the seal time from the vault still lets the room go', async () => {
    // The event was read and acknowledged before the restart: this process never sees it.
    const sealed_at = new Date(20_000)
    run.mockResolvedValue({ ran: true, transcript_sealed_at: sealed_at, host_user_id: 1, changed_items: 0, items: [], alerts: [], private: [] })

    await loop.tick(25_000)

    expect(run).toHaveBeenCalledTimes(1)
    expect(redis.sets.get(lib_room_stream_active_key)?.has(room_uid)).toBe(false)
    expect(loop.rooms.has(room_uid)).toBe(false)
    const added = redis.calls.filter(([command]) => command === 'XADD')
    expect(added).toHaveLength(1)
    expect(JSON.parse(added[0]![1].at(-1)!)).toEqual({ room_uid, transcript_sealed_at: sealed_at.toISOString() })
  })

  test('closed but not sealed yet after a restart: one more run at the seal, then let go', async () => {
    run.mockResolvedValue({ ran: true, transcript_sealed_at: new Date(20_000), host_user_id: 1, changed_items: 0, items: [], alerts: [], private: [] })
    await loop.tick(10_000)
    expect(redis.sets.get(lib_room_stream_active_key)?.has(room_uid)).toBe(true)
    // The seal time is known now, so the run happens at the seal, not 15 s after the last one.
    await loop.tick(20_000)
    expect(run).toHaveBeenCalledTimes(2)
    expect(redis.sets.get(lib_room_stream_active_key)?.has(room_uid)).toBe(false)
  })

  test('a closed room without a brief is let go too', async () => {
    run.mockResolvedValue({ ran: false, reason: 'no_brief', transcript_sealed_at: new Date(0) })
    await loop.tick(1_000)
    expect(redis.sets.get(lib_room_stream_active_key)?.has(room_uid)).toBe(false)
  })

  test('an open room is followed as before', async () => {
    await loop.tick(0)
    await loop.tick(clerk_tick_ms * 3)
    expect(redis.sets.get(lib_room_stream_active_key)?.has(room_uid)).toBe(true)
  })

  test('keeps a sealed room until its final run is not blocked by another', async () => {
    read.mockResolvedValueOnce([{ id: '4-0', type: 'room.closed', data: { transcript_sealed_at: new Date(0).toISOString() } }])
    run.mockResolvedValueOnce({ ran: false, reason: 'locked' })
    await loop.tick(1000)
    expect(redis.sets.get(lib_room_stream_active_key)?.has(room_uid)).toBe(true)
    await loop.tick(2000)
    expect(redis.sets.get(lib_room_stream_active_key)?.has(room_uid)).toBe(false)
  })

  test('lets go of a room that no longer exists', async () => {
    run.mockResolvedValueOnce({ ran: false, reason: 'no_room' })
    await loop.tick(0)
    expect(redis.sets.get(lib_room_stream_active_key)?.has(room_uid)).toBe(false)
  })

  test('a failing room does not stop the others', async () => {
    const other = '00000000-0000-4000-8000-000000000004'
    await redis.redis.send('SADD', [lib_room_stream_active_key, other])
    run.mockImplementation(async (uid) => {
      if (uid === room_uid) throw new Error('vault down')
      return { ran: true, transcript_sealed_at: null, host_user_id: 1, changed_items: 0, items: [], alerts: [], private: [] }
    })
    const error = spyOn(console, 'error').mockImplementation(() => undefined)

    await loop.tick(0)

    expect(run.mock.calls.map(([uid]) => uid).sort()).toEqual([room_uid, other].sort())
    expect(error).toHaveBeenCalledTimes(1)
    error.mockRestore()
  })
})
