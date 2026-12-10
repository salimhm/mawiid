import type { RedisClient } from 'bun'
import type { LanguageModel } from 'ai'
import type { create_database_client } from '@db/client.db'
import { lib_livekit_broadcast, lib_livekit_identity } from '@lib/livekit.lib'
import { lib_room_stream_active_key } from '@lib/room-stream.lib'
import { room_stream_event, room_topic, type type_room_event_anis_answer } from '@contracts/room'
import { ai_stream } from '@ai/stream.ai'
import { anis_voice_answer, type anis_voice_outcome } from '@agents/anis/voice/anis-voice.run.ai'
import type { ai_slots } from '@ai/slots.ai'
import { ai_error_name } from '@ai/log.ai'

const voice_group = 'anis_voice'
// Three model calls in flight at most: vLLM serves four, one stays free (guideline §5.5).
export const voice_concurrency = 3

export function anis_voice_event(outcome: anis_voice_outcome): type_room_event_anis_answer {
  return {
    type: 'anis.answer',
    room_uid: outcome.room_uid,
    anis_question_uid: outcome.anis_question_uid,
    status: outcome.status,
    ...outcome.answer,
  }
}

// Sends the answer to the asker only, on mawiid.anis.v1. It is saved already: the panel can
// also read it with GET /anis/ask.
export async function anis_voice_deliver(outcome: anis_voice_outcome) {
  try {
    await lib_livekit_broadcast(outcome.room_uid, room_topic.anis, anis_voice_event(outcome), [lib_livekit_identity(outcome.user_id)])
    return true
  } catch (error) {
    console.error('Could not send an Anis answer', outcome.room_uid, outcome.anis_question_uid, error)
    return false
  }
}

// Anis Voice's side of the agents service: its own consumer group on each room stream, so a
// long model call never holds up the Clerk.
export function create_voice_loop(
  database: ReturnType<typeof create_database_client>,
  redis: RedisClient,
  options: {
    consumer: string
    model?: LanguageModel
    model_id?: string
    deliver?: (outcome: anis_voice_outcome) => Promise<unknown>
    slots?: ai_slots
  },
) {
  const ready = new Set<string>()
  const deliver = options.deliver ?? anis_voice_deliver

  async function answer(room_uid: string, anis_question_uid: string) {
    try {
      const outcome = await anis_voice_answer(room_uid, anis_question_uid, database, redis, {
        model: options.model,
        model_id: options.model_id,
        slots: options.slots,
      })
      if (outcome) await deliver(outcome)
    } catch (error) {
      console.error('Anis Voice failed for a question', room_uid, anis_question_uid, ai_error_name(error))
    }
  }

  return {
    // One pass: reads every active room, then answers the questions found, three at a time.
    async tick() {
      const active = ((await redis.send('SMEMBERS', [lib_room_stream_active_key])) as string[] | null) ?? []
      const jobs: { room_uid: string; anis_question_uid: string }[] = []
      const read: { room_uid: string; ids: string[] }[] = []
      for (const room_uid of active) {
        try {
          if (!ready.has(room_uid)) {
            await ai_stream.ensure_group(redis, room_uid, voice_group)
            ready.add(room_uid)
          }
          const entries = await ai_stream.read(redis, room_uid, voice_group, options.consumer)
          read.push({ room_uid, ids: entries.map((entry) => entry.id) })
          for (const entry of entries)
            if (entry.type === room_stream_event.anis_question && typeof entry.data.anis_question_uid === 'string')
              jobs.push({ room_uid, anis_question_uid: entry.data.anis_question_uid })
        } catch (error) {
          console.error('Anis Voice could not read room', room_uid, error)
        }
      }
      for (const room_uid of ready) if (!active.includes(room_uid)) ready.delete(room_uid)

      let next = 0
      const worker = async () => {
        while (next < jobs.length) {
          const job = jobs[next++]!
          await answer(job.room_uid, job.anis_question_uid)
        }
      }
      await Promise.all(Array.from({ length: Math.min(voice_concurrency, jobs.length) }, worker))
      // Acknowledged once handled. A question left pending (a crash) can be asked again.
      for (const { room_uid, ids } of read) await ai_stream.ack(redis, room_uid, voice_group, ids)
      return jobs.length
    },
  }
}
