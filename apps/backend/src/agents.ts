import '@lib/env.lib'
import { hostname } from 'node:os'
import { create_database_client } from '@db/client.db'
import { lib_tenant_id } from '@lib/tenant.lib'
import { lib_agents_alive_key, lib_agents_alive_ttl_seconds } from '@lib/room-stream.lib'
import { create_redis_client } from '@storage/redis.storage'
import { create_clerk_loop } from '@ai/clerk/clerk-loop.ai'
import { clerk_deliver } from '@ai/clerk/clerk-deliver.ai'
import { ai_model_id } from '@ai/registry.ai'
import { create_voice_loop } from '@agent/anis-voice-loop.ai'
import { create_scribe_loop } from '@agent/anis-scribe-loop.ai'
import { create_ai_slots } from '@ai/slots.ai'
import { ai_agents_serve, ai_metrics, ai_model_probe } from '@ai/metrics.ai'
import { ai_error_name } from '@ai/log.ai'

// The agents service (guideline §5.1, §8.6): same image as the backend, its own process.
//   bun run src/agents.ts
// Three loops: the Clerk (rules, no model), Anis Voice and Anis Scribe (Qwen3). Voice and
// Scribe run only when LOCAL_LLM_* is set; the Clerk runs either way (sign-off check 3).
const agents_poll_ms = Number(process.env.AGENTS_POLL_MS) || 1000
// How often the local model is asked for its model list (health and mawiid_agents_model_up).
const agents_model_probe_ms = 30_000

function voice_configured() {
  try {
    return Boolean(ai_model_id() && process.env.LOCAL_LLM_BASE_URL)
  } catch {
    return false
  }
}

async function every(ms: number, stopping: () => boolean, name: string, work: () => Promise<unknown>) {
  while (!stopping()) {
    const started = Date.now()
    try {
      await work()
      ai_metrics.loop_pass(name, true)
    } catch (error) {
      ai_metrics.loop_pass(name, false)
      // The name only: an error from the vault or the model can carry meeting text (red line 11).
      console.error(`${name} pass failed`, ai_error_name(error))
    }
    await Bun.sleep(Math.max(100, ms - (Date.now() - started)))
  }
}

// Refuses to start in a shape that breaks a red line, before touching any meeting.
function agents_preflight() {
  // External agent telemetry is off (architecture §7.1): VoltAgent's cloud client only starts
  // with these keys, so they must not be set for this process.
  const cloud = ['VOLTAGENT_PUBLIC_KEY', 'VOLTAGENT_SECRET_KEY'].filter((name) => process.env[name])
  if (cloud.length) throw new Error(`Unset ${cloud.join(' and ')}: agent telemetry must stay inside the install (red line 2)`)
  // Every AI record carries tenant_id (architecture §8); missing outside dev is a hard stop.
  lib_tenant_id()
}

if (import.meta.main) {
  try {
    agents_preflight()
  } catch (error) {
    console.error('agents service not started:', error instanceof Error ? error.message : (error as { code?: string })?.code ?? error)
    process.exit(1)
  }
  const database = create_database_client()
  const redis = create_redis_client()
  const consumer = `${hostname()}-${process.pid}`
  const clerk = create_clerk_loop(database, redis, {
    consumer,
    // Saved in the vault first, then sent to the host on mawiid.anis.v1.
    on_result: async (room_uid, result) => {
      ai_metrics.clerk_run(result.ran ? 'ran' : result.reason, result.ran ? result.alerts.map((alert) => alert.kind) : [])
      if (!result.ran) return
      for (const alert of result.alerts)
        console.log(`[clerk] ${room_uid} alert ${alert.kind} (${alert.severity}) for user ${alert.recipient_user_id}`)
      await clerk_deliver.send(room_uid, result)
    },
  })
  // Three model calls in flight at most, across Voice and Scribe; Voice first (guideline §5.5).
  const slots = create_ai_slots(3)
  const voice = voice_configured() ? create_voice_loop(database, redis, { consumer, slots }) : null
  const scribe = voice ? create_scribe_loop(database, redis, { slots }) : null

  let stopping = false
  const is_stopping = () => stopping
  const stop = () => {
    stopping = true
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  // A busy health port must not stop the Clerk: warn and run without /health and /metrics.
  let server: ReturnType<typeof ai_agents_serve> | null = null
  try {
    server = ai_agents_serve(redis, { voice: Boolean(voice), slots })
    console.log(`agents service health on http://${server.hostname}:${server.port}/health and /metrics`)
  } catch (error) {
    const port = process.env.AGENTS_HEALTH_PORT || '3200'
    console.warn(
      (error as { code?: string })?.code === 'EADDRINUSE'
        ? `agents service: port ${port} is in use, so no /health or /metrics here. Another agents service is probably running (make stop), or set AGENTS_HEALTH_PORT.`
        : `agents service: no /health or /metrics (${ai_error_name(error)})`,
    )
  }
  console.log(`agents service started (clerk${voice ? ', anis voice, anis scribe' : '; anis voice and scribe off: LOCAL_LLM_* not set'}, poll ${agents_poll_ms} ms)`)

  await Promise.all([
    every(agents_poll_ms, is_stopping, 'Clerk', () => clerk.tick()),
    // POST /anis/ask refuses questions at once (503) when this key is missing.
    voice
      ? every(agents_poll_ms, is_stopping, 'Anis Voice', async () => {
          await redis.send('SET', [lib_agents_alive_key, consumer, 'EX', String(lib_agents_alive_ttl_seconds)])
          await voice.tick()
        })
      : Promise.resolve(),
    // Last in priority (guideline §5.5): one recap at a time, checked every 5 s.
    scribe ? every(5000, is_stopping, 'Anis Scribe', () => scribe.tick()) : Promise.resolve(),
    // Is the model reachable through the tunnel? Shown in /health and /metrics.
    voice ? every(agents_model_probe_ms, is_stopping, 'Model probe', () => ai_model_probe()) : Promise.resolve(),
  ])
  server?.stop(true)
  redis.close()
  await database.close()
  console.log('agents service stopped')
}
