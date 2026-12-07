import '@lib/env.lib'
import { hostname } from 'node:os'
import { create_database_client } from '@db/client.db'
import { lib_agents_alive_key, lib_agents_alive_ttl_seconds } from '@lib/room-stream.lib'
import { create_redis_client } from '@storage/redis.storage'
import { create_clerk_loop } from '@ai/clerk/clerk-loop.ai'
import { clerk_deliver } from '@ai/clerk/clerk-deliver.ai'
import { ai_model_id } from '@ai/registry.ai'
import { create_voice_loop } from '@agent/anis-voice-loop.ai'

// The agents service (guideline §5.1, §8.6): same image as the backend, its own process.
//   bun run src/agents.ts
// Two loops: the Clerk (rules, no model) and Anis Voice (Qwen3). Voice runs only when
// LOCAL_LLM_* is set; the Clerk runs either way (sign-off check 3).
const agents_poll_ms = Number(process.env.AGENTS_POLL_MS) || 1000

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
    } catch (error) {
      console.error(`${name} pass failed`, error)
    }
    await Bun.sleep(Math.max(100, ms - (Date.now() - started)))
  }
}

if (import.meta.main) {
  const database = create_database_client()
  const redis = create_redis_client()
  const consumer = `${hostname()}-${process.pid}`
  const clerk = create_clerk_loop(database, redis, {
    consumer,
    // Saved in the vault first, then sent to the host on mawiid.anis.v1.
    on_result: async (room_uid, result) => {
      if (!result.ran) return
      for (const alert of result.alerts)
        console.log(`[clerk] ${room_uid} alert ${alert.kind} (${alert.severity}) for user ${alert.recipient_user_id}`)
      await clerk_deliver.send(room_uid, result)
    },
  })
  const voice = voice_configured() ? create_voice_loop(database, redis, { consumer }) : null

  let stopping = false
  const is_stopping = () => stopping
  const stop = () => {
    stopping = true
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  console.log(`agents service started (clerk${voice ? ', anis voice' : ', anis voice off: LOCAL_LLM_* not set'}, poll ${agents_poll_ms} ms)`)

  await Promise.all([
    every(agents_poll_ms, is_stopping, 'Clerk', () => clerk.tick()),
    // POST /anis/ask refuses questions at once (503) when this key is missing.
    voice
      ? every(agents_poll_ms, is_stopping, 'Anis Voice', async () => {
          await redis.send('SET', [lib_agents_alive_key, consumer, 'EX', String(lib_agents_alive_ttl_seconds)])
          await voice.tick()
        })
      : Promise.resolve(),
  ])
  redis.close()
  await database.close()
  console.log('agents service stopped')
}
