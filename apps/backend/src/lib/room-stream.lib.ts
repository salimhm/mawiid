import type { RedisClient } from 'bun';
import {
  room_stream_event,
  type type_room_stream_anis_question,
  type type_room_stream_azimuth_question,
  type type_room_stream_room_closed,
  type type_room_stream_room_sealed,
  type type_room_stream_transcript_segment,
} from '@contracts/room';

// Bounded: an approximate cap per room, and the key expires two days after the last event.
const room_stream_max_length = 10_000;
const room_stream_ttl_seconds = 2 * 24 * 60 * 60;

export function lib_room_stream_key(room_uid: string) {
  return `room:${room_uid}:events`;
}

// Rooms the agents service watches: any room with a stream or a brief. The agents service
// removes a room once its transcript is sealed.
export const lib_room_stream_active_key = 'room_streams:active';

export async function lib_room_stream_activate(redis: RedisClient, room_uid: string) {
  await redis.send('SADD', [lib_room_stream_active_key, room_uid]);
}

type room_stream_entry =
  | { type: typeof room_stream_event.transcript_segment; data: type_room_stream_transcript_segment }
  | { type: typeof room_stream_event.room_closed; data: type_room_stream_room_closed }
  | { type: typeof room_stream_event.room_sealed; data: type_room_stream_room_sealed }
  | { type: typeof room_stream_event.anis_question; data: type_room_stream_anis_question }
  | { type: typeof room_stream_event.azimuth_question; data: type_room_stream_azimuth_question };

// Appends events in order. Errors are thrown, so the caller can fail the request and the
// sender retries (the transcript save is idempotent; consumers dedupe). `activate: false` for
// an event that must not make the agents service follow the room again (room.sealed).
export async function lib_room_stream_append(
  redis: RedisClient,
  room_uid: string,
  entries: room_stream_entry[],
  options: { activate?: boolean } = {},
) {
  if (entries.length === 0) return [];
  const key = lib_room_stream_key(room_uid);
  const ids: string[] = [];
  for (const entry of entries) {
    const id = await redis.send('XADD', [
      key,
      'MAXLEN',
      '~',
      String(room_stream_max_length),
      '*',
      'type',
      entry.type,
      'data',
      JSON.stringify(entry.data),
    ]);
    ids.push(String(id));
  }
  await redis.send('EXPIRE', [key, String(room_stream_ttl_seconds)]);
  if (options.activate !== false) await lib_room_stream_activate(redis, room_uid);
  return ids;
}

// After room_finished, the caption worker may still post its last batch (it flushes every
// 5 s). The transcript is sealed this long after the room closed.
export function lib_room_transcript_sealed_at(room_closed_at: Date) {
  const grace_ms = Number(process.env.ROOM_TRANSCRIPT_GRACE_MS) || 15_000;
  return new Date(room_closed_at.getTime() + grace_ms);
}

// Set by the agents service while Anis Voice runs. Long enough to cover one batch of model
// calls (3 × 15 s); without it, POST /anis/ask answers 503 at once instead of a silent wait.
export const lib_agents_alive_key = 'agents:voice:alive';
export const lib_agents_alive_ttl_seconds = 60;
export const lib_azimuth_alive_key = 'agents:azimuth:alive';

// room.sealed goes on the stream once per room, whichever agents process sees the seal first.
export function lib_room_sealed_marker_key(room_uid: string) {
  return `room:${room_uid}:sealed`;
}

// Scribe's queue: room_uid scored by the time its transcript is sealed. A sorted set survives
// restarts; the agents service takes rooms whose time has come.
export const lib_scribe_due_key = 'anis:scribe:due';

export async function lib_scribe_schedule(redis: RedisClient, room_uid: string, at: Date) {
  await redis.send('ZADD', [lib_scribe_due_key, String(at.getTime()), room_uid]);
}

// Who is in the room right now, from the LiveKit webhook (guideline §8.2: participant_joined and
// participant_left for the roster). One field per LiveKit participant sid, so someone in two tabs
// stays present until both have left. Read by meeting_get_roster; removed when the room closes.
const room_presence_ttl_seconds = 2 * 24 * 60 * 60;

export function lib_room_presence_key(room_uid: string) {
  return `room:${room_uid}:present`;
}

export async function lib_room_presence_join(redis: RedisClient, room_uid: string, participant_sid: string, user_id: number) {
  const key = lib_room_presence_key(room_uid);
  await redis.send('HSET', [key, participant_sid, String(user_id)]);
  await redis.send('EXPIRE', [key, String(room_presence_ttl_seconds)]);
}

export async function lib_room_presence_leave(redis: RedisClient, room_uid: string, participant_sid: string) {
  await redis.send('HDEL', [lib_room_presence_key(room_uid), participant_sid]);
}

export async function lib_room_presence(redis: RedisClient, room_uid: string): Promise<Set<number>> {
  const values = ((await redis.send('HVALS', [lib_room_presence_key(room_uid)])) ?? []) as string[];
  return new Set(values.map(Number).filter((user_id) => Number.isInteger(user_id) && user_id > 0));
}
