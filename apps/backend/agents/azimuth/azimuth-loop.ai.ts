import type { RedisClient } from 'bun'
import type { LanguageModel } from 'ai'
import type { create_database_client } from '@db/client.db'
import { lib_error } from '@lib/error.lib'
import { lib_livekit_broadcast, lib_livekit_identity } from '@lib/livekit.lib'
import { lib_room_stream_active_key } from '@lib/room-stream.lib'
import { room_stream_event, room_topic, type type_room_event_azimuth_answer } from '@contracts/room'
import { ai_stream } from '@ai/stream.ai'
import { ai_error_name } from '@ai/log.ai'
import type { ai_slots } from '@ai/slots.ai'
import { service_room_route } from '@module/main/participants/room-route.service'
import { service_vault_migration } from '@module/main/vault/vault-migration.service'
import { service_azimuth_query } from '@module/tenant/azimuth/azimuth-query.service'
import type { type_azimuth_reply } from '@agents/constant/types'
import { ai_workflow } from '@agents/workflow'
import { azimuth_fail, azimuth_runtime_key, type azimuth_runtime } from '@agents/azimuth/azimuth.run.ai'
import type { azimuth_gate } from '@agents/azimuth/gate/gate-client.ai'

const azimuth_group = 'azimuth'
export const azimuth_concurrency = 3

export type azimuth_outcome = {
  room_uid: string
  azimuth_query_uid: string
  user_id: number
  reply: type_azimuth_reply
}

export type azimuth_loop_options = {
  gate: azimuth_gate | null
  model?: LanguageModel
  model_id?: string
  slots?: ai_slots
  timeout_ms?: number
}

export function azimuth_event(outcome: azimuth_outcome): type_room_event_azimuth_answer {
  const { view_title, status, outcome: _outcome, ...answer } = outcome.reply
  return { type: 'azimuth.answer', room_uid: outcome.room_uid, azimuth_query_uid: outcome.azimuth_query_uid, status, view_title, ...answer }
}

export async function azimuth_deliver(outcome: azimuth_outcome) {
  try {
    await lib_livekit_broadcast(outcome.room_uid, room_topic.azimuth, azimuth_event(outcome), [lib_livekit_identity(outcome.user_id)])
    return true
  } catch (error) {
    console.error('Could not send an Azimuth answer', outcome.room_uid, outcome.azimuth_query_uid, ai_error_name(error))
    return false
  }
}

export async function azimuth_run(
  room_uid: string,
  azimuth_query_uid: string,
  database: ReturnType<typeof create_database_client>,
  redis: RedisClient,
  options: azimuth_loop_options,
): Promise<azimuth_outcome | null> {
  let vault: Awaited<ReturnType<typeof service_room_route.find>>
  try {
    vault = await service_room_route.find(room_uid, database, redis)
  } catch (error) {
    if (error === lib_error.room_not_found) return null
    throw error
  }
  return await service_vault_migration.run(room_uid, database, async () => {
    const query = await service_azimuth_query.find(vault, azimuth_query_uid)
    if (!query || query.azimuth_query_status !== 'pending') return null
    const room = await service_azimuth_query.find_room(vault, query.room_id)
    if (!room || room.room_uid !== room_uid) return null
    const runtime: azimuth_runtime = { database, vault, room, query, ...options }
    try {
      const execution = await ai_workflow.run(
        {
          tenant_id: query.tenant_id,
          meeting_id: room_uid,
          user_id: query.user_id,
          text: query.azimuth_query_question,
          addressed: 'azimuth',
          request_uid: azimuth_query_uid,
        },
        { context: new Map<string | symbol, unknown>([[azimuth_runtime_key, runtime]]) },
      )
      const reply = execution.result?.azimuth
      if (reply) return { room_uid, azimuth_query_uid, user_id: query.user_id, reply }
      console.error('Azimuth workflow ended without an answer', room_uid, azimuth_query_uid, execution.status)
    } catch (error) {
      console.error('Azimuth workflow failed', room_uid, azimuth_query_uid, ai_error_name(error))
    }
    const reply = await azimuth_fail(vault, query, room)
    return reply ? { room_uid, azimuth_query_uid, user_id: query.user_id, reply } : null
  })
}

export function create_azimuth_loop(
  database: ReturnType<typeof create_database_client>,
  redis: RedisClient,
  options: azimuth_loop_options & { consumer: string; deliver?: (outcome: azimuth_outcome) => Promise<unknown> },
) {
  const ready = new Set<string>()
  const deliver = options.deliver ?? azimuth_deliver
  const { consumer: _consumer, deliver: _deliver, ...run_options } = options

  async function answer(room_uid: string, azimuth_query_uid: string) {
    try {
      const outcome = await azimuth_run(room_uid, azimuth_query_uid, database, redis, run_options)
      if (outcome) await deliver(outcome)
    } catch (error) {
      console.error('Azimuth failed for a question', room_uid, azimuth_query_uid, ai_error_name(error))
    }
  }

  return {
    async tick() {
      const active = ((await redis.send('SMEMBERS', [lib_room_stream_active_key])) as string[] | null) ?? []
      const jobs: { room_uid: string; azimuth_query_uid: string }[] = []
      const read: { room_uid: string; ids: string[] }[] = []
      for (const room_uid of active) {
        try {
          if (!ready.has(room_uid)) {
            await ai_stream.ensure_group(redis, room_uid, azimuth_group)
            ready.add(room_uid)
          }
          const entries = await ai_stream.read(redis, room_uid, azimuth_group, options.consumer)
          read.push({ room_uid, ids: entries.map((entry) => entry.id) })
          for (const entry of entries)
            if (entry.type === room_stream_event.azimuth_question && typeof entry.data.azimuth_query_uid === 'string')
              jobs.push({ room_uid, azimuth_query_uid: entry.data.azimuth_query_uid })
        } catch (error) {
          console.error('Azimuth could not read room', room_uid, ai_error_name(error))
        }
      }
      for (const room_uid of ready) if (!active.includes(room_uid)) ready.delete(room_uid)

      let next = 0
      const worker = async () => {
        while (next < jobs.length) {
          const job = jobs[next++]!
          await answer(job.room_uid, job.azimuth_query_uid)
        }
      }
      await Promise.all(Array.from({ length: Math.min(azimuth_concurrency, jobs.length) }, worker))
      for (const { room_uid, ids } of read) await ai_stream.ack(redis, room_uid, azimuth_group, ids)
      return jobs.length
    },
  }
}
