import type { RedisClient } from 'bun'
import type { LanguageModel } from 'ai'
import type { create_database_client } from '@db/client.db'
import { lib_livekit_broadcast, lib_livekit_identity } from '@lib/livekit.lib'
import { lib_room_stream_active_key } from '@lib/room-stream.lib'
import type { lib_error_value } from '@lib/error.lib'
import { room_stream_event, room_topic } from '@contracts/room'
import { ai_stream } from '@ai/stream.ai'
import { ai_error_name } from '@ai/log.ai'
import type { ai_slots } from '@ai/slots.ai'
import type { adel_pack_loaded } from '@agents/adel/pack/pack.ai'
import { adel_question_run, adel_room_audit, adel_room_run, type adel_question_ref, type adel_run_result } from '@agents/adel/adel.run.ai'

const adel_group = 'adel'
// A batch that failed (vault or model error) is tried again on the next passes, then given up.
const adel_retry_max = 3

// Sends each new flag on mawiid.adel.v1 to the host and the moderators only (guideline §8.5), or to
// the person who asked when it is about their question.
// The flags are saved first: a lost packet is not lost data, GET /adel/flag reads them again.
// A failure is logged, never thrown.
export async function adel_deliver(result: adel_run_result) {
  const identities = result.recipient_user_ids.map(lib_livekit_identity)
  if (!identities.length) return 0
  let sent = 0
  for (const flag of result.flags) {
    try {
      await lib_livekit_broadcast(result.room_uid, room_topic.adel, flag, identities)
      sent++
    } catch (error) {
      console.error('Could not send on mawiid.adel.v1', result.room_uid, flag.flag_id, ai_error_name(error))
    }
  }
  return sent
}

// Adel's side of the agents service: its own consumer group on each room stream, so the
// Explainer's model calls never hold up the Clerk or Anis Voice. The packs are loaded once at
// start (src/agents.ts). If they could not load (a failed signature, a missing file), Adel
// flags nothing, and each room gets one audit row saying why (architecture §7: hard stop,
// audited); the room's phrases are still read and acknowledged.
export function create_adel_loop(
  database: ReturnType<typeof create_database_client>,
  redis: RedisClient,
  options: {
    consumer: string
    packs: readonly adel_pack_loaded[] | { error: lib_error_value }
    use_model: boolean
    model?: LanguageModel
    model_id?: string
    slots?: ai_slots
    timeout_ms?: number
    deliver?: (result: adel_run_result) => Promise<unknown>
  },
) {
  const ready = new Set<string>()
  // Phrases of a room still to look at after a failed pass, with the attempts made.
  const retry = new Map<string, { ids: Set<string>; questions: Map<string, adel_question_ref>; attempts: number }>()
  const deliver = options.deliver ?? adel_deliver
  const refused = 'error' in options.packs ? options.packs.error : null

  // The first time this process sees a room: which packs Adel watches it with, or why none.
  async function welcome(room_uid: string) {
    if (refused) return await adel_room_audit(room_uid, database, redis, 'adel.pack.refused', { code: refused.code })
    const packs = options.packs as readonly adel_pack_loaded[]
    return await adel_room_audit(room_uid, database, redis, 'adel.pack.loaded', {
      packs: packs.map((pack) => ({ pack_id: pack.pack_id, pack_version: pack.pack_version, signature: pack.signature })),
      model: options.use_model,
    })
  }

  async function step(room_uid: string) {
    if (!ready.has(room_uid)) {
      await ai_stream.ensure_group(redis, room_uid, adel_group)
      await welcome(room_uid)
      ready.add(room_uid)
    }
    const entries = await ai_stream.read(redis, room_uid, adel_group, options.consumer)
    const pending = retry.get(room_uid)
    const ids = new Set(pending?.ids ?? [])
    const questions = new Map(pending?.questions ?? [])
    for (const entry of entries) {
      if (entry.type === room_stream_event.transcript_segment && typeof entry.data.transcript_segment_id === 'string')
        ids.add(entry.data.transcript_segment_id)
      if (entry.type === room_stream_event.anis_question && typeof entry.data.anis_question_uid === 'string')
        questions.set(entry.data.anis_question_uid, { agent: 'anis', uid: entry.data.anis_question_uid })
      if (entry.type === room_stream_event.azimuth_question && typeof entry.data.azimuth_query_uid === 'string')
        questions.set(entry.data.azimuth_query_uid, { agent: 'azimuth', uid: entry.data.azimuth_query_uid })
    }
    // Acknowledged at once: a failed pass keeps its phrases in memory and tries them again.
    await ai_stream.ack(
      redis,
      room_uid,
      adel_group,
      entries.map((entry) => entry.id),
    )
    if (refused || (!ids.size && !questions.size)) {
      retry.delete(room_uid)
      return null
    }
    try {
      const run_options = {
        packs: options.packs as readonly adel_pack_loaded[],
        use_model: options.use_model,
        model: options.model,
        model_id: options.model_id,
        slots: options.slots,
        timeout_ms: options.timeout_ms,
      }
      const result = await adel_room_run(room_uid, [...ids], database, redis, run_options)
      if (result?.flags.length) await deliver(result)
      // Done with these, even if the questions below have to be tried again.
      ids.clear()
      const asked = await adel_question_run(room_uid, [...questions.values()], database, redis, run_options)
      for (const own of asked) if (own.flags.length) await deliver(own)
      retry.delete(room_uid)
      return { flags: (result?.flags.length ?? 0) + asked.reduce((sum, own) => sum + own.flags.length, 0) }
    } catch (error) {
      const attempts = (pending?.attempts ?? 0) + 1
      if (attempts >= adel_retry_max) {
        retry.delete(room_uid)
        console.error('Adel gave up on phrases of a room', room_uid, ids.size + questions.size, ai_error_name(error))
      } else {
        retry.set(room_uid, { ids, questions, attempts })
        console.error('Adel pass failed, will retry', room_uid, ai_error_name(error))
      }
      return null
    }
  }

  return {
    ready,
    retry,
    step,
    // One pass over every room the agents service follows. A failing room is logged and retried.
    async tick() {
      const active = ((await redis.send('SMEMBERS', [lib_room_stream_active_key])) as string[] | null) ?? []
      let flags = 0
      for (const room_uid of active) {
        try {
          flags += (await step(room_uid))?.flags ?? 0
        } catch (error) {
          console.error('Adel could not read room', room_uid, ai_error_name(error))
        }
      }
      for (const room_uid of ready) if (!active.includes(room_uid)) ready.delete(room_uid)
      for (const room_uid of retry.keys()) if (!active.includes(room_uid)) retry.delete(room_uid)
      return flags
    },
  }
}
