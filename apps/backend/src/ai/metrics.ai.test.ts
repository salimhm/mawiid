import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import type { RedisClient } from 'bun'
import { create_ai_slots } from '@ai/slots.ai'
import { ai_agents_health, ai_agents_serve, ai_metrics, ai_model_probe } from '@ai/metrics.ai'

const redis_up = { send: async (command: string) => (command === 'PING' ? 'PONG' : 'OK') } as unknown as RedisClient
const redis_down = { send: async () => Promise.reject(new Error('ECONNREFUSED')) } as unknown as RedisClient

let model_ok = true
const model = Bun.serve({
  port: 0,
  fetch(request) {
    if (request.headers.get('authorization') !== 'Bearer k') return new Response('no', { status: 401 })
    return model_ok ? Response.json({ data: [{ id: 'qwen3-30b-a3b' }] }) : new Response('down', { status: 502 })
  },
})
const env = { LOCAL_LLM_BASE_URL: `http://127.0.0.1:${model.port}/v1/`, LOCAL_LLM_BASE_API_KEY: 'k' }
afterAll(() => model.stop(true))

beforeEach(() => {
  ai_metrics.reset()
  model_ok = true
})

describe('ai_agents_health', () => {
  test('ok: Redis answers, the Clerk passed recently, the model is up', async () => {
    ai_metrics.loop_pass('Clerk', true, 1_000)
    expect(await ai_model_probe(env)).toBe(true)
    const health = await ai_agents_health(redis_up, { voice: true, now_ms: 2_000 })
    expect(health).toMatchObject({ status: 'ok', redis: true, loops: { Clerk: { ok: true } }, model: { state: 'up' } })
  })

  test('the model down is degraded, not unhealthy: the Clerk works without it (sign-off check 3)', async () => {
    ai_metrics.loop_pass('Clerk', true, 1_000)
    model_ok = false
    expect(await ai_model_probe(env)).toBe(false)
    expect(await ai_agents_health(redis_up, { voice: true, now_ms: 2_000 })).toMatchObject({ status: 'degraded', model: { state: 'down' } })
    expect(await ai_model_probe({ LOCAL_LLM_BASE_URL: 'http://127.0.0.1:1/v1' }, 500)).toBe(false)
  })

  test('unhealthy: Redis down, or the Clerk loop stalled or never passed', async () => {
    expect((await ai_agents_health(redis_up, { voice: false })).status).toBe('unhealthy')
    ai_metrics.loop_pass('Clerk', true, 0)
    expect((await ai_agents_health(redis_up, { voice: false, now_ms: 61_000 })).status).toBe('unhealthy')
    expect((await ai_agents_health(redis_down, { voice: false, now_ms: 1_000 })).status).toBe('unhealthy')
    expect((await ai_agents_health(redis_up, { voice: false, now_ms: 1_000 })).model.state).toBe('off')
  })

  test('no model configured: the probe does nothing', async () => {
    expect(await ai_model_probe({})).toBeNull()
  })
})

describe('ai_metrics.render', () => {
  test('counters, the Voice latency histogram and the slots, with outcome labels only', () => {
    ai_metrics.loop_pass('Clerk', true)
    ai_metrics.loop_pass('Anis Voice', false)
    ai_metrics.clerk_run('ran', ['closing'])
    ai_metrics.clerk_run('locked')
    ai_metrics.voice_answer('answered', 3_200)
    ai_metrics.voice_answer('timeout', 8_100)
    ai_metrics.scribe_run('draft')
    const text = ai_metrics.render(create_ai_slots(3))
    expect(text).toContain('mawiid_agents_loop_failures_total{loop="Anis_Voice"} 1')
    expect(text).toContain('mawiid_agents_clerk_runs_total{result="locked"} 1')
    expect(text).toContain('mawiid_agents_clerk_alerts_total{kind="closing"} 1')
    expect(text).toContain('mawiid_agents_anis_voice_answers_total{outcome="timeout"} 1')
    expect(text).toContain('mawiid_agents_anis_voice_seconds_bucket{le="4"} 1')
    expect(text).toContain('mawiid_agents_anis_voice_seconds_bucket{le="8"} 1')
    expect(text).toContain('mawiid_agents_anis_voice_seconds_bucket{le="10"} 2')
    expect(text).toContain('mawiid_agents_anis_voice_seconds_count 2')
    expect(text).toContain('mawiid_agents_anis_scribe_runs_total{status="draft"} 1')
    expect(text).toContain('mawiid_agents_model_up -1')
    expect(text).toContain('mawiid_agents_model_calls_in_flight 0')
  })
})

describe('ai_agents_serve', () => {
  test('GET /health and /metrics; 503 when unhealthy; nothing else', async () => {
    const server = ai_agents_serve(redis_up, { voice: false, port: 0, hostname: '127.0.0.1' })
    try {
      const base = `http://127.0.0.1:${server.port}`
      expect((await fetch(`${base}/health`)).status).toBe(503)
      ai_metrics.loop_pass('Clerk', true)
      const health = await fetch(`${base}/health`)
      expect(health.status).toBe(200)
      expect(((await health.json()) as { status: string }).status).toBe('ok')
      const metrics = await fetch(`${base}/metrics`)
      expect(metrics.headers.get('content-type')).toContain('text/plain')
      expect(await metrics.text()).toContain('mawiid_agents_loop_passes_total{loop="Clerk"} 1')
      expect((await fetch(`${base}/other`)).status).toBe(404)
      expect((await fetch(`${base}/health`, { method: 'POST' })).status).toBe(405)
    } finally {
      server.stop(true)
    }
  })
})
