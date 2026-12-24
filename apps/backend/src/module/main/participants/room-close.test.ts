import { afterAll, beforeEach, describe, expect, mock, setSystemTime, spyOn, test } from 'bun:test'
import type { RedisClient } from 'bun'
import type { create_database_client } from '@db/client.db'
import type { Room } from '@db/generated/tenant/client.ts'
import { lib_error } from '@lib/error.lib'
import { service_room_close } from '@module/main/participants/room-close.service'
import { service_room_route } from '@module/main/participants/room-route.service'
import { service_room_timer } from '@module/main/participants/room-timer.service'

const route_find = spyOn(service_room_route, 'find')
const timer_notify = spyOn(service_room_timer, 'notify').mockResolvedValue(undefined)

afterAll(() => {
  route_find.mockRestore()
  // Unfreeze the clock: later test files wait on real time.
  setSystemTime()
  timer_notify.mockRestore()
})

const room_uid = '00000000-0000-4000-8000-000000000001'
const now = new Date('2026-12-07T10:00:00.000Z')
const database = {} as ReturnType<typeof create_database_client>

function create_room(room_status = 'live', room_closed_at: Date | null = null, room_close_reason: string | null = null) {
  return { room_id: 4, room_uid, room_status, room_closed_at, room_close_reason } as Room
}

function create_vault(room: Room | null, count = 1) {
  return {
    room: {
      findFirst: mock(async (): Promise<Room | null> => room),
      updateMany: mock((input: unknown) => ({ kind: 'update', input })),
    },
    audit: { create: mock((input: unknown) => ({ kind: 'audit', input })) },
    $transaction: mock(async (_operations: unknown[]) => [{ count }, {}]),
  }
}

function create_redis() {
  const keys = new Set<string>()
  const send = mock(async (command: string, args: string[]): Promise<unknown> => {
    if (command === 'SET') {
      if (keys.has(args[0]!)) return null
      keys.add(args[0]!)
      return 'OK'
    }
    if (command === 'XADD') return '1-0'
    return 1
  })
  const del = mock(async (key: string) => (keys.delete(key) ? 1 : 0))
  return { redis: { send, del } as unknown as RedisClient, send, del }
}

const xadd_calls = (send: ReturnType<typeof create_redis>['send']) => send.mock.calls.filter(([command]) => command === 'XADD')

beforeEach(() => {
  setSystemTime(now)
  route_find.mockReset()
  timer_notify.mockClear()
  timer_notify.mockResolvedValue(undefined)
})

describe('service_room_close.finish', () => {
  test('closes a live room, audits it, stops the timer and emits room.closed with the seal time', async () => {
    const vault = create_vault(create_room())
    route_find.mockResolvedValue(vault as never)
    const { redis, send } = create_redis()

    const room = await service_room_close.finish(room_uid, 'empty', database, redis)

    expect(room?.room_status).toBe('closed')
    expect(room?.room_close_reason).toBe('empty')
    expect(vault.room.updateMany).toHaveBeenCalledWith({
      where: { room_id: 4, room_status: { not: 'closed' } },
      data: { room_status: 'closed', room_closed_at: now, room_close_reason: 'empty' },
    })
    expect(vault.audit.create).toHaveBeenCalledTimes(1)
    expect(timer_notify).toHaveBeenCalledTimes(1)
    const xadd = xadd_calls(send)
    expect(xadd).toHaveLength(1)
    expect(xadd[0]![1][0]).toBe(`room:${room_uid}:events`)
    expect(xadd[0]![1][6]).toBe('room.closed')
    // Scribe is scheduled for the moment the transcript is sealed.
    expect(send).toHaveBeenCalledWith('ZADD', ['anis:scribe:due', String(now.getTime() + 15_000), room_uid])
    expect(JSON.parse(xadd[0]![1][8]!)).toEqual({
      room_uid,
      room_close_reason: 'empty',
      room_closed_at: now.toISOString(),
      transcript_sealed_at: new Date(now.getTime() + 15_000).toISOString(),
    })
  })

  test('keeps the first reason when the room is already closed', async () => {
    const closed_at = new Date(now.getTime() - 60_000)
    const vault = create_vault(create_room('closed', closed_at, 'ended'))
    route_find.mockResolvedValue(vault as never)
    const { redis, send } = create_redis()

    const room = await service_room_close.finish(room_uid, 'empty', database, redis)

    expect(room?.room_close_reason).toBe('ended')
    expect(vault.$transaction).not.toHaveBeenCalled()
    expect(timer_notify).not.toHaveBeenCalled()
    // Closed by another path (POST /room/close later): the stream still learns once.
    expect(JSON.parse(xadd_calls(send)[0]![1][8]!).room_close_reason).toBe('ended')
  })

  test('sends room.closed once, even when LiveKit retries the webhook', async () => {
    const vault = create_vault(create_room())
    route_find.mockResolvedValue(vault as never)
    const { redis, send } = create_redis()

    await service_room_close.finish(room_uid, 'empty', database, redis)
    vault.room.findFirst.mockResolvedValue(create_room('closed', now, 'empty'))
    await service_room_close.finish(room_uid, 'empty', database, redis)

    expect(xadd_calls(send)).toHaveLength(1)
  })

  test('a failed append is sent again on the retry', async () => {
    const vault = create_vault(create_room())
    route_find.mockResolvedValue(vault as never)
    const { redis, send } = create_redis()
    const error = new Error('redis down')
    const real = send.getMockImplementation()!
    let failed = false
    send.mockImplementation(async (command: string, args: string[]) => {
      if (command === 'XADD' && !failed) {
        failed = true
        throw error
      }
      return await real(command, args)
    })

    await expect(service_room_close.finish(room_uid, 'empty', database, redis)).rejects.toBe(error)
    vault.room.findFirst.mockResolvedValue(create_room('closed', now, 'empty'))
    await service_room_close.finish(room_uid, 'empty', database, redis)

    expect(xadd_calls(send).length).toBe(2)
  })

  test('ignores rooms Mawiid does not know', async () => {
    route_find.mockRejectedValue(lib_error.room_not_found)
    const { redis, send } = create_redis()

    expect(await service_room_close.finish(room_uid, 'empty', database, redis)).toBeNull()
    expect(send).not.toHaveBeenCalled()
  })

  test('does not stop the close when the timer notice fails', async () => {
    const vault = create_vault(create_room())
    route_find.mockResolvedValue(vault as never)
    timer_notify.mockRejectedValueOnce(new Error('publish failed'))
    const { redis } = create_redis()

    const room = await service_room_close.finish(room_uid, 'empty', database, redis)

    expect(room?.room_status).toBe('closed')
  })
})
