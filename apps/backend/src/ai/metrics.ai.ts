import type { RedisClient } from 'bun'
import type { ai_slots } from '@ai/slots.ai'

// The agents service's health check and metrics (guideline §11.2 challenge 8: every model call
// crosses one tunnel, so the service shows whether the model answers and how Anis is doing).
// Labels are outcomes, kinds and loop names only: never a room, a question or meeting text.

const voice_buckets_s = [0.5, 1, 2, 4, 6, 8, 10, 15]
const azimuth_buckets_s = [1, 2, 4, 6, 8, 10, 15, 30]

type counter = Map<string, number>
const counters = {
  loop_passes: new Map() as counter,
  loop_failures: new Map() as counter,
  clerk_runs: new Map() as counter,
  clerk_alerts: new Map() as counter,
  voice_answers: new Map() as counter,
  cues: new Map() as counter,
  scribe_runs: new Map() as counter,
  azimuth_answers: new Map() as counter,
}
const voice_latency = { buckets: Array<number>(voice_buckets_s.length).fill(0), count: 0, sum: 0 }
const azimuth_latency = { buckets: Array<number>(azimuth_buckets_s.length).fill(0), count: 0, sum: 0 }
const loop_last_ok_ms = new Map<string, number>()
let model: { up: boolean | null; checked_ms: number | null; latency_ms: number | null } = { up: null, checked_ms: null, latency_ms: null }

const add = (map: counter, label: string, by = 1) => map.set(label, (map.get(label) ?? 0) + by)

export const ai_metrics = {
  loop_pass(loop: string, ok: boolean, now_ms = Date.now()) {
    add(counters.loop_passes, loop)
    if (ok) loop_last_ok_ms.set(loop, now_ms)
    else add(counters.loop_failures, loop)
  },
  clerk_run(result: 'ran' | string, alert_kinds: string[] = []) {
    add(counters.clerk_runs, result)
    for (const kind of alert_kinds) add(counters.clerk_alerts, kind)
  },
  voice_answer(outcome: string, latency_ms: number) {
    add(counters.voice_answers, outcome)
    const seconds = latency_ms / 1000
    voice_buckets_s.forEach((bucket, index) => {
      if (seconds <= bucket) voice_latency.buckets[index]!++
    })
    voice_latency.count++
    voice_latency.sum += seconds
  },
  cues(outcome: string) {
    add(counters.cues, outcome)
  },
  scribe_run(status: string) {
    add(counters.scribe_runs, status)
  },
  azimuth_answer(outcome: string, latency_ms: number) {
    add(counters.azimuth_answers, outcome)
    const seconds = latency_ms / 1000
    azimuth_buckets_s.forEach((bucket, index) => {
      if (seconds <= bucket) azimuth_latency.buckets[index]!++
    })
    azimuth_latency.count++
    azimuth_latency.sum += seconds
  },
  model_checked(up: boolean, latency_ms: number | null, now_ms = Date.now()) {
    model = { up, checked_ms: now_ms, latency_ms }
  },
  reset() {
    for (const map of Object.values(counters)) map.clear()
    voice_latency.buckets.fill(0)
    voice_latency.count = 0
    voice_latency.sum = 0
    azimuth_latency.buckets.fill(0)
    azimuth_latency.count = 0
    azimuth_latency.sum = 0
    loop_last_ok_ms.clear()
    model = { up: null, checked_ms: null, latency_ms: null }
  },

  render(slots?: ai_slots) {
    const rows: string[] = []
    const family = (name: string, type: 'counter' | 'gauge' | 'histogram', help: string) => rows.push(`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`)
    const labelled = (name: string, label: string, map: counter) => {
      for (const [value, count] of map) rows.push(`${name}{${label}="${value.replace(/[^\w.-]/g, '_')}"} ${count}`)
    }
    family('mawiid_agents_loop_passes_total', 'counter', 'Passes of each agents service loop.')
    labelled('mawiid_agents_loop_passes_total', 'loop', counters.loop_passes)
    family('mawiid_agents_loop_failures_total', 'counter', 'Passes that threw.')
    labelled('mawiid_agents_loop_failures_total', 'loop', counters.loop_failures)
    family('mawiid_agents_clerk_runs_total', 'counter', 'Clerk runs by result (ran, locked, no_room, ...).')
    labelled('mawiid_agents_clerk_runs_total', 'result', counters.clerk_runs)
    family('mawiid_agents_clerk_alerts_total', 'counter', 'Clerk alerts saved, by kind.')
    labelled('mawiid_agents_clerk_alerts_total', 'kind', counters.clerk_alerts)
    family('mawiid_agents_anis_voice_answers_total', 'counter', 'Anis Voice answers by outcome (answered, needs_azimuth, empty, timeout, invalid, error).')
    labelled('mawiid_agents_anis_voice_answers_total', 'outcome', counters.voice_answers)
    family('mawiid_agents_anis_voice_seconds', 'histogram', 'Anis Voice answer time, model call and checks (target: 8 s).')
    voice_buckets_s.forEach((bucket, index) => rows.push(`mawiid_agents_anis_voice_seconds_bucket{le="${bucket}"} ${voice_latency.buckets[index]}`))
    rows.push(`mawiid_agents_anis_voice_seconds_bucket{le="+Inf"} ${voice_latency.count}`)
    rows.push(`mawiid_agents_anis_voice_seconds_sum ${voice_latency.sum}`, `mawiid_agents_anis_voice_seconds_count ${voice_latency.count}`)
    family('mawiid_agents_anis_cues_total', 'counter', 'Anis cue suggestions by outcome (answered, timeout, invalid, error).')
    labelled('mawiid_agents_anis_cues_total', 'outcome', counters.cues)
    family('mawiid_agents_anis_scribe_runs_total', 'counter', 'Anis Scribe runs by status (draft, failed, exists, empty, no_room).')
    labelled('mawiid_agents_anis_scribe_runs_total', 'status', counters.scribe_runs)
    family('mawiid_agents_azimuth_answers_total', 'counter', 'Azimuth answers by outcome (answered, answered_template, no_rows, no_view, no_grant, cap, not_sure, timeout, ...).')
    labelled('mawiid_agents_azimuth_answers_total', 'outcome', counters.azimuth_answers)
    family('mawiid_agents_azimuth_seconds', 'histogram', 'Azimuth answer time from the question (target: 10 s).')
    azimuth_buckets_s.forEach((bucket, index) => rows.push(`mawiid_agents_azimuth_seconds_bucket{le="${bucket}"} ${azimuth_latency.buckets[index]}`))
    rows.push(`mawiid_agents_azimuth_seconds_bucket{le="+Inf"} ${azimuth_latency.count}`)
    rows.push(`mawiid_agents_azimuth_seconds_sum ${azimuth_latency.sum}`, `mawiid_agents_azimuth_seconds_count ${azimuth_latency.count}`)
    family('mawiid_agents_model_up', 'gauge', '1 when the local model answered the last check, 0 when not, -1 before the first check or when it is off.')
    rows.push(`mawiid_agents_model_up ${model.up === null ? -1 : model.up ? 1 : 0}`)
    if (slots) {
      family('mawiid_agents_model_calls_in_flight', 'gauge', 'Model calls in flight (at most 3).')
      rows.push(`mawiid_agents_model_calls_in_flight ${slots.in_flight}`)
      family('mawiid_agents_model_calls_queued', 'gauge', 'Model calls waiting for a slot.')
      rows.push(`mawiid_agents_model_calls_queued ${slots.queued}`)
    }
    return `${rows.join('\n')}\n`
  },
}

// Asks the local model server for its model list: cheap, and it crosses the tunnel.
export async function ai_model_probe(env: Record<string, string | undefined> = process.env, timeout_ms = 3000) {
  const base = env.LOCAL_LLM_BASE_URL?.replace(/\/+$/, '')
  if (!base) return null
  const started = Date.now()
  try {
    const response = await fetch(`${base}/models`, {
      headers: env.LOCAL_LLM_BASE_API_KEY ? { authorization: `Bearer ${env.LOCAL_LLM_BASE_API_KEY}` } : {},
      signal: AbortSignal.timeout(timeout_ms),
    })
    const up = response.ok
    ai_metrics.model_checked(up, Date.now() - started)
    return up
  } catch {
    ai_metrics.model_checked(false, null)
    return false
  }
}

// Healthy: Redis answers and the Clerk loop passed recently. The model being down makes the
// service "degraded", not unhealthy: the Clerk keeps working without it (sign-off check 3).
export async function ai_agents_health(redis: RedisClient, options: { voice: boolean; stale_ms?: number; now_ms?: number }) {
  const now_ms = options.now_ms ?? Date.now()
  const stale_ms = options.stale_ms ?? 60_000
  let redis_ok = false
  try {
    redis_ok = String(await redis.send('PING', [])) === 'PONG'
  } catch {
    redis_ok = false
  }
  const loops = Object.fromEntries(
    [...loop_last_ok_ms].map(([loop, at]) => [loop, { ok: now_ms - at <= stale_ms, last_ok_s_ago: Math.round((now_ms - at) / 1000) }]),
  )
  const clerk_ok = Boolean(loops.Clerk?.ok)
  const healthy = redis_ok && clerk_ok
  const model_state = !options.voice ? 'off' : model.up === null ? 'unknown' : model.up ? 'up' : 'down'
  return {
    status: !healthy ? ('unhealthy' as const) : model_state === 'down' ? ('degraded' as const) : ('ok' as const),
    redis: redis_ok,
    loops,
    model: { state: model_state, checked_s_ago: model.checked_ms === null ? null : Math.round((now_ms - model.checked_ms) / 1000), latency_ms: model.latency_ms },
  }
}

// GET /health (503 when unhealthy) and GET /metrics (Prometheus text). Local by default:
// AGENTS_HEALTH_HOST=0.0.0.0 to let Prometheus scrape it from another container.
export function ai_agents_serve(redis: RedisClient, options: { voice: boolean; slots?: ai_slots; port?: number; hostname?: string }) {
  return Bun.serve({
    port: options.port ?? (Number(process.env.AGENTS_HEALTH_PORT) || 3200),
    hostname: options.hostname ?? (process.env.AGENTS_HEALTH_HOST || '127.0.0.1'),
    async fetch(request) {
      const { pathname } = new URL(request.url)
      if (request.method !== 'GET') return new Response('method not allowed', { status: 405 })
      if (pathname === '/health') {
        const health = await ai_agents_health(redis, { voice: options.voice })
        return Response.json(health, { status: health.status === 'unhealthy' ? 503 : 200 })
      }
      if (pathname === '/metrics') return new Response(ai_metrics.render(options.slots), { headers: { 'content-type': 'text/plain; version=0.0.4' } })
      return new Response('not found', { status: 404 })
    },
  })
}
