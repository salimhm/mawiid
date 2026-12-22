import '@lib/env.lib'
import { hostname } from 'node:os'
import { create_database_client } from '@db/client.db'
import { lib_tenant_id } from '@lib/tenant.lib'
import { lib_agents_alive_key, lib_agents_alive_ttl_seconds, lib_azimuth_alive_key } from '@lib/room-stream.lib'
import { create_redis_client } from '@storage/redis.storage'
import { ai_model_id } from '@agents/registery'
import { clerk_deliver, create_clerk_loop, create_cues_loop, create_scribe_loop, create_voice_loop } from '@agents/anis'
import { adel_pack_selection, create_adel_loop } from '@agents/adel'
import { create_azimuth_loop } from '@agents/azimuth/azimuth-loop.ai'
import { azimuth_gate_config } from '@agents/azimuth/gate/gate-client.ai'
import { lib_error, type lib_error_value } from '@lib/error.lib'
import { create_ai_slots } from '@ai/slots.ai'
import { ai_agents_serve, ai_metrics, ai_model_probe } from '@ai/metrics.ai'
import { ai_error_name } from '@ai/log.ai'
import { lib_retention } from '@lib/retention.lib'
import { service_retention } from '@module/main/retention/retention.service'

// The agents service (guideline §5.1, §8.6): same image as the backend, its own process.
//   bun run src/agents.ts
// Four loops: the Clerk (rules, no model), Anis Voice and Anis Scribe (Qwen3), and Adel
// (detectors and rules, with the Explainer on Qwen3). Voice and Scribe run only when
// MODEL_GATEWAY_URL or SERVED_MODEL_NAME is set; the Clerk and Adel run either way (sign-off check 3; Adel then flags with
// the default note).
const agents_poll_ms = Number(process.env.AGENTS_POLL_MS) || 1000
const agents_cues_poll_ms = 250
// Looks this often whether the daily retention run is due.
const agents_retention_poll_ms = 60_000
// How often the local model is asked for its model list (health and mawiid_agents_model_up).
const agents_model_probe_ms = 30_000

function voice_configured() {
  try {
    return Boolean(ai_model_id() && process.env.MODEL_GATEWAY_URL)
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
  const warehouse_env = ['WAREHOUSE_URL', 'WAREHOUSE_USER', 'WAREHOUSE_PASSWORD', 'AZIMUTH_WAREHOUSE_URL']
  if (warehouse_env.some((name) => process.env[name])) throw new Error('Warehouse configuration belongs only in the Purpose Gate process')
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
  const cues = voice ? create_cues_loop(redis, { slots }) : null
  // Adel's packs, loaded once (guideline §6.2). A failed signature or a missing pack stops Adel
  // only: he flags nothing and audits why in each room; the other loops run.
  const adel_packs = await adel_pack_selection().catch((error: unknown) => {
    const known = typeof error === 'object' && error !== null && 'code' in error && 'status' in error
    console.error('Adel packs not loaded:', known ? (error as lib_error_value).code : ai_error_name(error))
    return { error: known ? (error as lib_error_value) : lib_error.adel_pack_invalid }
  })
  const adel = create_adel_loop(database, redis, { consumer, packs: adel_packs, use_model: Boolean(voice), slots })
  const gate = azimuth_gate_config()
  const azimuth = voice && gate ? create_azimuth_loop(database, redis, { consumer, gate, slots }) : null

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
    const port = process.env.AGENTS_HEALTH_PORT || '8081'
    console.warn(
      (error as { code?: string })?.code === 'EADDRINUSE'
        ? `agents service: port ${port} is in use, so no /health or /metrics here. Another agents service is probably running (make stop), or set AGENTS_HEALTH_PORT.`
        : `agents service: no /health or /metrics (${ai_error_name(error)})`,
    )
  }
  console.log(`agents service started (clerk${voice ? ', anis voice, anis scribe' : '; anis voice and scribe off: MODEL_GATEWAY_URL or SERVED_MODEL_NAME not set'}, poll ${agents_poll_ms} ms)`)
  console.log(
    'error' in adel_packs
      ? `adel off: packs not loaded (${adel_packs.error.code})`
      : `adel on: ${adel_packs.map((pack) => `${pack.pack_id} ${pack.pack_version}${pack.signature === 'verified' ? '' : ' (unsigned, dev)'}`).join(', ')}; explainer ${voice ? 'on the model gateway' : 'off, rules only'}`,
  )
  console.log(azimuth ? `azimuth on: gate ${gate!.url}` : `azimuth off: ${voice ? 'PURPOSE_GATE_URL or GATE_SERVICE_TOKEN not set' : 'MODEL_GATEWAY_URL or SERVED_MODEL_NAME not set'}`)

  const { meeting_days, audit_days } = lib_retention()
  console.log(`retention on: meetings ${meeting_days} days after they end, audit ${database.shared_vault ? 'append-only' : `${audit_days} days`}`)

  // Not awaited with the loops below: it sleeps longer than a stop should wait.
  void every(agents_retention_poll_ms, is_stopping, 'Retention', async () => {
    const result = await service_retention.tick(database, redis)
    if (result) console.log(`[retention] ${result.meetings} meetings and ${result.audits} audits deleted in ${result.vaults} vaults, ${result.failed} failed`)
  })

  await Promise.all([
    every(agents_poll_ms, is_stopping, 'Clerk', () => clerk.tick()),
    // POST /anis/ask refuses questions at once (503) when this key is missing.
    voice
      ? every(agents_poll_ms, is_stopping, 'Anis Voice', async () => {
          await redis.send('SET', [lib_agents_alive_key, consumer, 'EX', String(lib_agents_alive_ttl_seconds)])
          await voice.tick()
        })
      : Promise.resolve(),
    // Someone is writing an agenda and waiting: looked at more often.
    cues ? every(agents_cues_poll_ms, is_stopping, 'Anis cues', () => cues.tick()) : Promise.resolve(),
    // Adel: detectors on every new phrase, the Explainer within the shared model slots.
    every(agents_poll_ms, is_stopping, 'Adel', () => adel.tick()),
    azimuth
      ? every(agents_poll_ms, is_stopping, 'Azimuth', async () => {
          await redis.send('SET', [lib_azimuth_alive_key, consumer, 'EX', String(lib_agents_alive_ttl_seconds)])
          await azimuth.tick()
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
  process.exit(0)
}
