import { afterAll, beforeEach, describe, expect, mock, setSystemTime, spyOn, test } from 'bun:test'
import type { RedisClient } from 'bun'
import type { create_database_client } from '@db/client.db'
import type { Room } from '@db/generated/tenant/client.ts'
import { lib_error } from '@lib/error.lib'

const publish = mock(async () => undefined)
const authorize = mock()
const route_find = mock()

mock.module('@module/main/participants/event.service', () => ({
  service_event: {
    publish,
    envelope: (type: string, data: unknown) => ({ type, version: 1, data, sent_at: new Date().toISOString() }),
  },
}))

// Only authorize is faked, on the real room service: a mock.module of the whole service would
// leak into later test files (Bun keeps module mocks for the run).
process.env.LIVEKIT_URL ||= 'http://localhost:7880'
process.env.LIVEKIT_API_KEY ||= 'devkey'
process.env.LIVEKIT_API_SECRET ||= 'secret'
const { service_room } = await import('@module/main/participants/room.service')
const authorize_spy = spyOn(service_room, 'authorize').mockImplementation(authorize as never)
afterAll(() => {
  authorize_spy.mockRestore()
  // Unfreeze the clock: later test files wait on real time.
  setSystemTime()
})

mock.module('@module/main/participants/room-route.service', () => ({
  service_room_route: { find: route_find },
}))

const { service_room_timer } = await import('@module/main/participants/room-timer.service')

const room_uid = '00000000-0000-4000-8000-000000000001'
const now = new Date('2026-12-04T10:00:00.000Z')
const database = {} as ReturnType<typeof create_database_client>
const redis = {} as RedisClient

function create_room(room_started_at: Date | null, room_status = 'open') {
  return { room_id: 4, room_uid, room_status, room_started_at } as Room
}

function create_live(started_ms: number) {
  return { name: room_uid, creationTime: BigInt(Math.floor(started_ms / 1000)), creationTimeMs: BigInt(started_ms) }
}

function create_vault(count = 1) {
  return {
    room: {
      updateMany: mock(async (_input: unknown) => ({ count })),
      findFirst: mock(async (): Promise<Room | null> => create_room(null)),
    },
    roomMember: {
      findMany: mock(async () => [{ user_id: 1 }, { user_id: 2 }]),
    },
  }
}

beforeEach(() => {
  setSystemTime(now)
  publish.mockClear()
  authorize.mockReset()
  route_find.mockReset()
})

describe('service_room_timer.data', () => {
  test('returns the elapsed time of a started room', () => {
    const data = service_room_timer.data(create_room(new Date(now.getTime() - 90_500)))

    expect(data).toEqual({ room_uid, room_started_at: '2026-12-04T09:58:29.500Z', room_elapsed_ms: 90_500 })
  })

  test('returns no elapsed time before the room starts or once it is closed', () => {
    expect(service_room_timer.data(create_room(null)).room_elapsed_ms).toBeNull()
    expect(service_room_timer.data(create_room(new Date(now.getTime() - 1000), 'closed')).room_elapsed_ms).toBeNull()
  })
})

describe('service_room_timer.update', () => {
  test('stores the LiveKit start time and notifies active members', async () => {
    const vault = create_vault()
    const started_ms = now.getTime() - 2000

    const room = await service_room_timer.update(vault as never, create_room(null), create_live(started_ms), redis)

    expect(room.room_started_at?.getTime()).toBe(started_ms)
    expect(vault.room.updateMany).toHaveBeenCalledTimes(1)
    expect(publish).toHaveBeenCalledWith(redis, [1, 2], 'room.timer', {
      room_uid,
      room_started_at: new Date(started_ms).toISOString(),
      room_elapsed_ms: 2000,
    })
  })

  test('keeps the stored time when LiveKit reports the same or an older start', async () => {
    const vault = create_vault()
    const stored = new Date(now.getTime() - 5000)

    const same = await service_room_timer.update(vault as never, create_room(stored), create_live(stored.getTime()), redis)
    const older = await service_room_timer.update(vault as never, create_room(stored), create_live(stored.getTime() - 60_000), redis)

    expect(same.room_started_at).toBe(stored)
    expect(older.room_started_at).toBe(stored)
    expect(vault.room.updateMany).not.toHaveBeenCalled()
    expect(publish).not.toHaveBeenCalled()
  })

  test('restarts the timer when LiveKit recreates the room', async () => {
    const vault = create_vault()
    const started_ms = now.getTime() - 1000

    const room = await service_room_timer.update(
      vault as never,
      create_room(new Date(now.getTime() - 86_400_000)),
      create_live(started_ms),
      redis,
    )

    expect(room.room_started_at?.getTime()).toBe(started_ms)
    expect(publish).toHaveBeenCalledTimes(1)
  })

  test('does not notify twice when another join already stored the time', async () => {
    const vault = create_vault(0)

    await service_room_timer.update(vault as never, create_room(null), create_live(now.getTime()), redis)

    expect(publish).not.toHaveBeenCalled()
  })
})

describe('service_room_timer.start', () => {
  test('ignores rooms that are not routed to a vault', async () => {
    route_find.mockRejectedValue(lib_error.room_not_found)

    expect(await service_room_timer.start(create_live(now.getTime()), database, redis)).toBeNull()
  })

  test('updates the routed room', async () => {
    const vault = create_vault()
    route_find.mockResolvedValue(vault)

    const room = await service_room_timer.start(create_live(now.getTime()), database, redis)

    expect(room?.room_started_at?.getTime()).toBe(now.getTime())
  })
})

describe('service_room_timer.find', () => {
  test('returns a timer envelope for a room member', async () => {
    authorize.mockResolvedValue({ room: create_room(new Date(now.getTime() - 3000)) })

    const envelope = await service_room_timer.find(room_uid, { user_id: 1 }, database, redis)

    expect(authorize).toHaveBeenCalledWith(room_uid, { user_id: 1 }, database, redis)
    expect(envelope).toMatchObject({ type: 'room.timer', version: 1, data: { room_uid, room_elapsed_ms: 3000 } })
  })

  test('rejects users who are not members', async () => {
    authorize.mockRejectedValue(lib_error.forbidden)

    await expect(service_room_timer.find(room_uid, { user_id: 9 }, database, redis)).rejects.toBe(lib_error.forbidden)
  })
})
