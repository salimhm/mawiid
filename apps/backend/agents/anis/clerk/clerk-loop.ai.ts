import type { RedisClient } from 'bun'
import type { create_database_client } from '@db/client.db'
import { lib_room_sealed_marker_key, lib_room_stream_active_key, lib_room_stream_append } from '@lib/room-stream.lib'
import { room_stream_event } from '@contracts/room'
import { ai_stream } from '@ai/stream.ai'
import { clerk_room, type clerk_run_result } from '@agents/anis/clerk/clerk-room.ai'

const clerk_group = 'anis'
// New phrases trigger a run; without any, time is still checked this often (guideline §6.1).
export const clerk_tick_ms = 30_000

type clerk_room_state = { group_ready: boolean; last_run_ms: number | null; sealed_at_ms: number | null }

// The Clerk's side of the agents service: reads each active room's stream, runs the rules
// when phrases arrive or every 30 s, and stops following a room once its transcript is sealed.
export function create_clerk_loop(
  database: ReturnType<typeof create_database_client>,
  redis: RedisClient,
  options: { consumer: string; on_result?: (room_uid: string, result: clerk_run_result) => void | Promise<void> },
) {
  const rooms = new Map<string, clerk_room_state>()

  async function step(room_uid: string, now_ms: number) {
    let state = rooms.get(room_uid)
    if (!state) {
      state = { group_ready: false, last_run_ms: null, sealed_at_ms: null }
      rooms.set(room_uid, state)
    }
    if (!state.group_ready) {
      await ai_stream.ensure_group(redis, room_uid, clerk_group)
      state.group_ready = true
    }
    const entries = await ai_stream.read(redis, room_uid, clerk_group, options.consumer)
    for (const entry of entries) {
      if (entry.type !== room_stream_event.room_closed && entry.type !== room_stream_event.room_sealed) continue
      const sealed = Date.parse(String(entry.data.transcript_sealed_at ?? ''))
      state.sealed_at_ms = Number.isFinite(sealed) ? sealed : now_ms
    }
    let sealed = state.sealed_at_ms !== null && now_ms >= state.sealed_at_ms
    let done = false
    if (entries.length > 0 || sealed || state.last_run_ms === null || now_ms - state.last_run_ms >= clerk_tick_ms) {
      const result = await clerk_room.run(room_uid, database, redis, new Date(now_ms))
      const finished = result.ran || result.reason !== 'locked'
      if (finished) state.last_run_ms = now_ms
      // The vault knows the room closed even when this process never read room.closed (a
      // restart after it was acknowledged): learn the seal time from the run.
      if (state.sealed_at_ms === null && 'transcript_sealed_at' in result && result.transcript_sealed_at)
        state.sealed_at_ms = result.transcript_sealed_at.getTime()
      // This run happened after the seal, so it was the final one.
      sealed = state.sealed_at_ms !== null && now_ms >= state.sealed_at_ms
      // Let go once the final run after the seal is done, or when the room no longer exists.
      done = (sealed && finished) || (!result.ran && result.reason === 'no_room')
      await options.on_result?.(room_uid, result)
    }
    // Recomputed from the vault, so an entry needs no work of its own once read.
    await ai_stream.ack(
      redis,
      room_uid,
      clerk_group,
      entries.map((entry) => entry.id),
    )
    if (done) {
      // The transcript is final and the Clerk has had its last word: room.sealed, once.
      if (sealed && (await redis.send('SET', [lib_room_sealed_marker_key(room_uid), '1', 'NX', 'EX', String(2 * 24 * 60 * 60)])))
        await lib_room_stream_append(
          redis,
          room_uid,
          [{ type: room_stream_event.room_sealed, data: { room_uid, transcript_sealed_at: new Date(state.sealed_at_ms!).toISOString() } }],
          { activate: false },
        )
      await redis.send('SREM', [lib_room_stream_active_key, room_uid])
      rooms.delete(room_uid)
    }
  }

  return {
    rooms,
    step,
    // One pass over every active room. A failing room is logged and retried next pass.
    async tick(now_ms = Date.now()) {
      const active = ((await redis.send('SMEMBERS', [lib_room_stream_active_key])) as string[] | null) ?? []
      for (const room_uid of rooms.keys()) if (!active.includes(room_uid)) rooms.delete(room_uid)
      for (const room_uid of active) {
        try {
          await step(room_uid, now_ms)
        } catch (error) {
          console.error('Clerk failed for room', room_uid, error)
        }
      }
    },
  }
}
