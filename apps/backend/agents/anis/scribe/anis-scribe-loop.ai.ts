import type { RedisClient } from 'bun'
import type { LanguageModel } from 'ai'
import type { create_database_client } from '@db/client.db'
import { lib_livekit_broadcast, lib_livekit_identity } from '@lib/livekit.lib'
import { lib_scribe_due_key } from '@lib/room-stream.lib'
import { room_topic, type type_room_event_anis_recap } from '@contracts/room'
import { anis_scribe_draft, type anis_scribe_outcome } from '@agents/anis/scribe/anis-scribe.run.ai'
import type { ai_slots } from '@ai/slots.ai'
import { ai_error_name } from '@ai/log.ai'
import { ai_metrics, ai_model_probe } from '@ai/metrics.ai'

// The recap waits for the person (guideline §5.5: Scribe runs last), so failures are retried
// a few times, a minute apart. While the model is down Scribe waits, however long, and none of
// its tries are used up (book §13).
export const scribe_retry_ms = 60_000
export const scribe_attempts_max = 5
const scribe_lock_ttl_ms = 15 * 60_000
const scribe_attempts_key = 'anis:scribe:attempts'

// Tells the host a draft is ready to review (members hear once the host confirms it:
// anis_recap_notify_members). The room has usually ended, so this often reaches nobody: the
// end page reads the recap with GET /anis/recap.
export async function anis_scribe_notify(outcome: Extract<anis_scribe_outcome, { status: 'draft' }>) {
  const event: type_room_event_anis_recap = {
    type: 'anis.recap',
    room_uid: outcome.room_uid,
    status: 'draft',
    recap_draft_version: outcome.recap_draft_version,
  }
  await lib_livekit_broadcast(outcome.room_uid, room_topic.anis, event, [lib_livekit_identity(outcome.host_user_id)]).catch(() => undefined)
}

// Scribe's side of the agents service: one recap at a time, from the rooms whose transcript is
// sealed (anis:scribe:due, filled when a room closes).
export function create_scribe_loop(
  database: ReturnType<typeof create_database_client>,
  redis: RedisClient,
  options: {
    model?: LanguageModel
    model_id?: string
    notify?: (outcome: Extract<anis_scribe_outcome, { status: 'draft' }>) => Promise<unknown>
    slots?: ai_slots
    // Is the model there? False is down; null is not known, and Scribe tries.
    model_up?: () => Promise<boolean | null>
  } = {},
) {
  const model_up = options.model_up ?? (() => ai_model_probe())
  const notify = options.notify ?? anis_scribe_notify

  return {
    async tick(now_ms = Date.now()): Promise<{ room_uid: string; outcome: anis_scribe_outcome } | null> {
      const due = ((await redis.send('ZRANGEBYSCORE', [lib_scribe_due_key, '-inf', String(now_ms), 'LIMIT', '0', '1'])) as string[] | null) ?? []
      const room_uid = due[0]
      if (!room_uid) return null
      const lock = `anis:scribe:lock:${room_uid}`
      if (!(await redis.send('SET', [lock, '1', 'NX', 'PX', String(scribe_lock_ttl_ms)]))) return null
      try {
        let outcome: anis_scribe_outcome
        try {
          outcome = await anis_scribe_draft(room_uid, database, redis, { model: options.model, model_id: options.model_id, slots: options.slots })
        } catch (error) {
          console.error('Anis Scribe failed', room_uid, ai_error_name(error))
          outcome = { status: 'failed', reason: 'error' }
        }
        ai_metrics.scribe_run(outcome.status)
        if (outcome.status === 'failed') {
          if (outcome.reason !== 'invalid' && (await model_up()) === false) {
            await redis.send('ZADD', [lib_scribe_due_key, String(now_ms + scribe_retry_ms), room_uid])
            return { room_uid, outcome }
          }
          const attempts = Number(await redis.send('HINCRBY', [scribe_attempts_key, room_uid, '1']))
          if (attempts < scribe_attempts_max) {
            await redis.send('ZADD', [lib_scribe_due_key, String(now_ms + scribe_retry_ms), room_uid])
            return { room_uid, outcome }
          }
          console.error(`Anis Scribe gave up on ${room_uid} after ${attempts} attempts`)
        }
        await redis.send('ZREM', [lib_scribe_due_key, room_uid])
        await redis.send('HDEL', [scribe_attempts_key, room_uid])
        if (outcome.status === 'draft') {
          console.log(`[scribe] ${room_uid} recap draft ready (${outcome.chunks} chunks, ${outcome.dropped} unbacked lines dropped)`)
          await notify(outcome)
        }
        return { room_uid, outcome }
      } finally {
        await redis.send('DEL', [lock])
      }
    },
  }
}
