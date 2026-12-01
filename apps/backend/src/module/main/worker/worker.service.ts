import type { RedisClient } from 'bun'
import type { Static } from 'elysia'
import { lib_error } from '@lib/error.lib'
import { lib_internal_authorized } from '@lib/internal.lib'
import { lib_livekit_translator_agent } from '@lib/livekit.lib'
import { dto_worker } from '@module/main/worker/worker.dto'

// One hash for every worker that reported: field `<agent_name>|<worker_id>`, value the last report.
const worker_key = 'worker:heartbeat'
// A worker reports about every 30 s: three missed reports and it counts as down.
const worker_alive_ms = Number(process.env.WORKER_HEARTBEAT_TIMEOUT_MS) || 90_000
// Reports older than this are forgotten: the backend no longer expects that worker back.
const worker_forget_ms = 7 * 24 * 60 * 60 * 1000
const worker_monitor_ms = 30_000
const worker_mismatch_log_seconds = 60

type worker_report = { agent_name: string; worker_id: string; active_rooms: number; at: number }
type worker_status = Static<(typeof dto_worker.health.response)[200]>['data']

// alive: a worker with the backend's agent name reported recently.
// down: one did before, and has gone quiet. Captions can fail at once instead of waiting for LiveKit.
// unknown: none ever reported (for example it runs without MAWIID_BACKEND_URL): rely on the dispatch check.
export type worker_availability = 'alive' | 'down' | 'unknown'

function worker_parse(value: string): worker_report | null {
  try {
    const report = JSON.parse(value) as worker_report
    return typeof report.agent_name === 'string' && typeof report.at === 'number' ? report : null
  } catch {
    return null
  }
}

export const service_worker = {
  async heartbeat(
    body: Static<typeof dto_worker.heartbeat.body>,
    authorization: string | undefined,
    redis: RedisClient,
  ): Promise<Static<typeof dto_worker.heartbeat.response>> {
    if (!lib_internal_authorized(authorization)) throw lib_error.unauthorized
    const report: worker_report = { ...body, at: Date.now() }
    await redis.hset(worker_key, { [`${body.agent_name}|${body.worker_id}`]: JSON.stringify(report) })
    const matched = body.agent_name === lib_livekit_translator_agent
    if (!matched) {
      const fresh = await redis.send('SET', [
        `worker:mismatch:${body.agent_name}`,
        '1',
        'EX',
        String(worker_mismatch_log_seconds),
        'NX',
      ])
      if (fresh) {
        console.error(
          `AI worker ${body.worker_id} is registered as "${body.agent_name}", but the backend dispatches "${lib_livekit_translator_agent}":`,
          'LiveKit will never send it a room. Set the same LIVEKIT_TRANSLATOR_AGENT on both.',
        )
      }
    }
    return { data: { matched, backend_agent_name: lib_livekit_translator_agent } }
  },

  async reports(redis: RedisClient) {
    const now = Date.now()
    const fields = await redis.hgetall(worker_key)
    const reports: worker_report[] = []
    const forgotten: string[] = []
    for (const [field, value] of Object.entries(fields ?? {})) {
      const report = worker_parse(value)
      if (!report || now - report.at > worker_forget_ms) forgotten.push(field)
      else reports.push(report)
    }
    if (forgotten.length > 0) await redis.hdel(worker_key, forgotten[0]!, ...forgotten.slice(1))
    return reports
  },

  async status(redis: RedisClient): Promise<worker_status & { seen: boolean }> {
    const now = Date.now()
    const reports = await service_worker.reports(redis)
    const alive = reports.filter((report) => now - report.at <= worker_alive_ms)
    const workers = alive
      .filter((report) => report.agent_name === lib_livekit_translator_agent)
      .map((report) => ({
        agent_name: report.agent_name,
        worker_id: report.worker_id,
        active_rooms: report.active_rooms,
        last_seen_ms: now - report.at,
      }))
    const other_agents = [
      ...new Set(alive.map((report) => report.agent_name).filter((name) => name !== lib_livekit_translator_agent)),
    ]
    return {
      healthy: workers.length > 0,
      agent_name: lib_livekit_translator_agent,
      workers,
      other_agents,
      seen: reports.some((report) => report.agent_name === lib_livekit_translator_agent),
    }
  },

  async availability(redis: RedisClient): Promise<worker_availability> {
    try {
      const status = await service_worker.status(redis)
      if (status.healthy) return 'alive'
      return status.seen ? 'down' : 'unknown'
    } catch {
      // Redis trouble must not block captions: fall back to the dispatch check.
      return 'unknown'
    }
  },

  async health(authorization: string | undefined, redis: RedisClient) {
    if (!lib_internal_authorized(authorization)) throw lib_error.unauthorized
    const { seen: _seen, ...status } = await service_worker.status(redis)
    return status
  },

  // Logs when the caption worker goes down or comes back, so a wrong agent name or a stopped
  // worker shows in the backend log before anyone turns captions on. Returns a stop function.
  monitor(redis: RedisClient) {
    let last: 'alive' | 'down' | null = null
    const check = async () => {
      let status: Awaited<ReturnType<typeof service_worker.status>>
      try {
        status = await service_worker.status(redis)
      } catch {
        return
      }
      const now: 'alive' | 'down' = status.healthy ? 'alive' : 'down'
      if (now === last) return
      last = now
      if (now === 'alive') {
        console.log(`Caption worker "${status.agent_name}" is alive (${status.workers.length} reporting).`)
        return
      }
      const others = status.other_agents.length
        ? ` Workers are reporting under ${status.other_agents.map((name) => `"${name}"`).join(', ')}: set the same LIVEKIT_TRANSLATOR_AGENT on both.`
        : ' Check that the AI worker is running with MAWIID_BACKEND_URL and INTERNAL_SERVICE_TOKEN set.'
      console.error(
        `No caption worker "${status.agent_name}" has reported in the last ${worker_alive_ms / 1000} s: captions will not work.${others}`,
      )
    }
    // Give workers one heartbeat window after the backend starts before calling them down.
    const first = setTimeout(() => void check(), worker_alive_ms)
    const timer = setInterval(() => void check(), worker_monitor_ms)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  },
}
