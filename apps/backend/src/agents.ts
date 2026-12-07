import '@lib/env.lib'
import { hostname } from 'node:os'
import { create_database_client } from '@db/client.db'
import { create_redis_client } from '@storage/redis.storage'
import { create_clerk_loop } from '@ai/clerk/clerk-loop.ai'
import { clerk_deliver } from '@ai/clerk/clerk-deliver.ai'

// The agents service (guideline §5.1, §8.6): same image as the backend, its own process.
//   bun run src/agents.ts
// MVP1 day 2: the Clerk only. Anis Voice, Adel and Azimuth join this loop later.
const agents_poll_ms = Number(process.env.AGENTS_POLL_MS) || 1000

if (import.meta.main) {
  const database = create_database_client()
  const redis = create_redis_client()
  const clerk = create_clerk_loop(database, redis, {
    consumer: `${hostname()}-${process.pid}`,
    // Saved in the vault first, then sent to the host on mawiid.anis.v1.
    on_result: async (room_uid, result) => {
      if (!result.ran) return
      for (const alert of result.alerts)
        console.log(`[clerk] ${room_uid} alert ${alert.kind} (${alert.severity}) for user ${alert.recipient_user_id}`)
      await clerk_deliver.send(room_uid, result)
    },
  })

  let stopping = false
  const stop = () => {
    stopping = true
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  console.log(`agents service started (clerk, poll ${agents_poll_ms} ms)`)

  while (!stopping) {
    const started = Date.now()
    try {
      await clerk.tick(started)
    } catch (error) {
      console.error('Clerk pass failed', error)
    }
    await Bun.sleep(Math.max(100, agents_poll_ms - (Date.now() - started)))
  }
  redis.close()
  await database.close()
  console.log('agents service stopped')
}
