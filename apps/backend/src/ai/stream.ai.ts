import type { RedisClient } from 'bun'
import { lib_room_stream_key } from '@lib/room-stream.lib'

export type ai_stream_entry = { id: string; type: string; data: Record<string, unknown> }

// XREADGROUP answers { key: [[id, [field, value, ...]], ...] } (RESP3, Bun) or
// [[key, [[id, [...]], ...]]] (RESP2). Both become a flat list of entries.
export function ai_stream_parse(reply: unknown): ai_stream_entry[] {
  if (!reply) return []
  const streams: unknown[] = Array.isArray(reply) ? reply.map((stream) => (stream as unknown[])[1]) : Object.values(reply as object)
  const entries: ai_stream_entry[] = []
  for (const stream of streams) {
    for (const raw of (stream as unknown[]) ?? []) {
      const [id, fields] = raw as [string, string[]]
      const map: Record<string, string> = {}
      for (let index = 0; index + 1 < (fields ?? []).length; index += 2) map[fields[index]!] = fields[index + 1]!
      let data: Record<string, unknown> = {}
      try {
        data = JSON.parse(map.data ?? '{}')
      } catch {
        // A malformed entry is acknowledged and skipped.
      }
      entries.push({ id: String(id), type: map.type ?? '', data })
    }
  }
  return entries
}

// One consumer group per agent on each room stream (guideline §8.1 step 5). The group
// position lives in Redis, so a restarted service continues where it stopped.
export const ai_stream = {
  async ensure_group(redis: RedisClient, room_uid: string, group: string) {
    try {
      await redis.send('XGROUP', ['CREATE', lib_room_stream_key(room_uid), group, '0', 'MKSTREAM'])
    } catch (error) {
      if (!String(error).includes('BUSYGROUP')) throw error
    }
  },

  async read(redis: RedisClient, room_uid: string, group: string, consumer: string, count = 200) {
    const reply = await redis.send('XREADGROUP', ['GROUP', group, consumer, 'COUNT', String(count), 'STREAMS', lib_room_stream_key(room_uid), '>'])
    return ai_stream_parse(reply)
  },

  async ack(redis: RedisClient, room_uid: string, group: string, ids: string[]) {
    if (ids.length) await redis.send('XACK', [lib_room_stream_key(room_uid), group, ...ids])
  },
}
