import { afterEach, describe, expect, spyOn, test } from 'bun:test'
import type { WebhookEvent } from 'livekit-server-sdk'

process.env.LIVEKIT_URL ||= 'ws://localhost:7880'
process.env.LIVEKIT_API_KEY ||= 'devkey'
process.env.LIVEKIT_API_SECRET ||= 'secret'

const { create_test_redis } = await import('@db/test-vault.db')
const { lib_livekit_webhook } = await import('@lib/livekit.lib')
const { lib_room_presence, lib_room_presence_key } = await import('@lib/room-stream.lib')
const { service_participant } = await import('@module/main/participants/participant.service')

const room_uid = '00000000-0000-4000-8000-000000000042'
const receive = spyOn(lib_livekit_webhook, 'receive')
const join = spyOn(service_participant, 'join')

let next_id = 0
function event(kind: string, identity: string, sid: string) {
  return { id: `EV_${++next_id}`, event: kind, room: { name: room_uid }, participant: { identity, sid } } as unknown as WebhookEvent
}

async function deliver(redis: unknown, value: WebhookEvent) {
  receive.mockResolvedValueOnce(value)
  return await service_participant.webhook('{}', 'token', {} as never, redis as never)
}

afterEach(() => {
  receive.mockReset()
  join.mockReset()
})

describe('webhook presence (guideline §8.2: participant_joined and participant_left for the roster)', () => {
  test('a person who joins is present until they leave', async () => {
    const { redis } = create_test_redis()
    join.mockResolvedValue(false)

    await deliver(redis, event('participant_joined', 'user_7', 'PA_1'))
    expect(await lib_room_presence(redis as never, room_uid)).toEqual(new Set([7]))

    await deliver(redis, event('participant_left', 'user_7', 'PA_1'))
    expect(await lib_room_presence(redis as never, room_uid)).toEqual(new Set())
  })

  test('someone removed on join is not counted, and agents are never people', async () => {
    const { redis, hashes } = create_test_redis()
    join.mockResolvedValue(true) // banned or not allowed: removed from LiveKit

    await deliver(redis, event('participant_joined', 'user_8', 'PA_2'))
    join.mockResolvedValue(false)
    await deliver(redis, event('participant_joined', 'agent-AJ_1', 'PA_3'))

    expect(hashes.get(lib_room_presence_key(room_uid))?.size ?? 0).toBe(0)
  })
})
