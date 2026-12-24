import { afterEach, describe, expect, spyOn, test } from 'bun:test'
import type { RedisClient } from 'bun'

process.env.LIVEKIT_URL ||= 'http://localhost:7880'
process.env.LIVEKIT_API_KEY ||= 'devkey'
process.env.LIVEKIT_API_SECRET ||= 'secret'
process.env.INTERNAL_SERVICE_TOKEN = 'worker-test-token'

const { service_worker } = await import('@module/main/worker/worker.service')
const { lib_error } = await import('@lib/error.lib')
const { lib_livekit_translator_agent: agent_name } = await import('@lib/livekit.lib')

const authorization = 'Bearer worker-test-token'

function create_fake_redis() {
  const hash = new Map<string, string>()
  const keys = new Set<string>()
  const redis = {
    hset: async (_key: string, fields: Record<string, string>) => {
      for (const [field, value] of Object.entries(fields)) hash.set(field, value)
      return 1
    },
    hgetall: async () => Object.fromEntries(hash),
    hdel: async (_key: string, ...fields: string[]) => fields.filter((field) => hash.delete(field)).length,
    send: async (command: string, args: string[]) => {
      if (command !== 'SET') throw new Error(`unexpected ${command}`)
      if (keys.has(args[0]!)) return null
      keys.add(args[0]!)
      return 'OK'
    },
  }
  return { redis: redis as unknown as RedisClient, hash }
}

function age(hash: Map<string, string>, field: string, age_ms: number) {
  const report = JSON.parse(hash.get(field)!)
  hash.set(field, JSON.stringify({ ...report, at: Date.now() - age_ms }))
}

const log_error = spyOn(console, 'error').mockImplementation(() => {})

afterEach(() => log_error.mockClear())

describe('service_worker.heartbeat', () => {
  test('refuses a call without the internal token', async () => {
    const { redis } = create_fake_redis()
    const body = { agent_name, worker_id: 'w1', active_rooms: 0 }

    await expect(service_worker.heartbeat(body, undefined, redis)).rejects.toBe(lib_error.unauthorized)
    await expect(service_worker.heartbeat(body, 'Bearer wrong', redis)).rejects.toBe(lib_error.unauthorized)
  })

  test('accepts a worker with the backend agent name', async () => {
    const { redis } = create_fake_redis()

    const { data } = await service_worker.heartbeat({ agent_name, worker_id: 'w1', active_rooms: 2 }, authorization, redis)

    expect(data).toEqual({ matched: true, backend_agent_name: agent_name })
    expect(log_error).not.toHaveBeenCalled()
  })

  test('flags a worker under another agent name, logging it once a minute', async () => {
    const { redis } = create_fake_redis()
    const body = { agent_name: 'mawiid-translator-typo', worker_id: 'w1', active_rooms: 0 }

    const { data } = await service_worker.heartbeat(body, authorization, redis)
    await service_worker.heartbeat(body, authorization, redis)

    expect(data.matched).toBe(false)
    expect(log_error).toHaveBeenCalledTimes(1)
  })
})

describe('service_worker.status', () => {
  test('is unknown until a matching worker has ever reported', async () => {
    const { redis } = create_fake_redis()
    await service_worker.heartbeat({ agent_name: 'other', worker_id: 'w1', active_rooms: 0 }, authorization, redis)

    expect(await service_worker.availability(redis)).toBe('unknown')
    const status = await service_worker.health(authorization, redis)
    expect(status.healthy).toBe(false)
    expect(status.other_agents).toEqual(['other'])
  })

  test('is alive while a matching worker reports, and down once it goes quiet', async () => {
    const { redis, hash } = create_fake_redis()
    await service_worker.heartbeat({ agent_name, worker_id: 'w1', active_rooms: 3 }, authorization, redis)

    expect(await service_worker.availability(redis)).toBe('alive')
    const status = await service_worker.health(authorization, redis)
    expect(status.workers).toEqual([
      { agent_name, worker_id: 'w1', active_rooms: 3, last_seen_ms: expect.any(Number) },
    ])

    age(hash, `${agent_name}|w1`, 5 * 60 * 1000)
    expect(await service_worker.availability(redis)).toBe('down')
  })

  test('forgets workers that have not reported for a week', async () => {
    const { redis, hash } = create_fake_redis()
    await service_worker.heartbeat({ agent_name, worker_id: 'w1', active_rooms: 0 }, authorization, redis)
    age(hash, `${agent_name}|w1`, 8 * 24 * 60 * 60 * 1000)

    expect(await service_worker.availability(redis)).toBe('unknown')
    expect(hash.size).toBe(0)
  })

  test('falls back to unknown when Redis fails', async () => {
    const redis = { hgetall: async () => Promise.reject(new Error('down')) } as unknown as RedisClient

    expect(await service_worker.availability(redis)).toBe('unknown')
  })

  test('health needs the internal token', async () => {
    const { redis } = create_fake_redis()

    await expect(service_worker.health(undefined, redis)).rejects.toBe(lib_error.unauthorized)
  })
})

describe('worker routes', async () => {
  const { Elysia } = await import('elysia')
  const { lib_middleware_error } = await import('@lib/middleware.lib')
  const { controller_worker } = await import('@module/main/worker/worker.controller')

  function create_app() {
    const { redis } = create_fake_redis()
    return new Elysia().decorate('redis', redis).use(lib_middleware_error).use(controller_worker)
  }

  const heartbeat = (body: unknown, token = authorization) =>
    new Request('http://localhost/worker/heartbeat', {
      method: 'POST',
      headers: { authorization: token, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  const health = (token = authorization) => new Request('http://localhost/worker/health', { headers: { authorization: token } })

  test('health answers 503 until a matching worker reports, then 200', async () => {
    const app = create_app()

    const before = await app.handle(health())
    expect(before.status).toBe(503)
    expect(((await before.json()) as any).data.healthy).toBe(false)

    const sent = await app.handle(heartbeat({ agent_name, worker_id: 'w1', active_rooms: 0 }))
    expect(sent.status).toBe(200)
    expect(((await sent.json()) as any).data.matched).toBe(true)

    const after = await app.handle(health())
    expect(after.status).toBe(200)
    expect(((await after.json()) as any).data.workers).toHaveLength(1)
  })

  test('refuses calls with a wrong token', async () => {
    const app = create_app()

    expect((await app.handle(health('Bearer wrong'))).status).toBe(401)
    expect((await app.handle(heartbeat({ agent_name, worker_id: 'w1', active_rooms: 0 }, 'Bearer wrong'))).status).toBe(401)
  })
})
