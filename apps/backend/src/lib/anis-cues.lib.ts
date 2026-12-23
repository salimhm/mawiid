import type { RedisClient } from 'bun'

export type lib_anis_cues_reply = { outcome: string; cues: string[]; model: string; tokens_in: number; tokens_out: number; latency_ms: number }

const wait_ms = 9_000
const poll_ms = 100

// A request to the agents service and its reply, through Redis. The agenda point's title is in Redis
// only until the agents service takes it, 15 s at most: before a meeting exists there is no vault to
// keep it in.
export const lib_anis_cues = {
  ttl_seconds: 15,
  queue_key: 'anis:cues:queue',
  request_key: (id: string) => `anis:cues:request:${id}`,
  reply_key: (id: string) => `anis:cues:reply:${id}`,

  // Null when no reply came in time.
  async ask(redis: RedisClient, input: { title: string; goal: string; kept: string }, timeout_ms = wait_ms): Promise<lib_anis_cues_reply | null> {
    const id = crypto.randomUUID()
    await redis.send('SET', [lib_anis_cues.request_key(id), JSON.stringify(input), 'EX', String(lib_anis_cues.ttl_seconds)])
    await redis.send('LPUSH', [lib_anis_cues.queue_key, id])
    await redis.send('EXPIRE', [lib_anis_cues.queue_key, String(lib_anis_cues.ttl_seconds)])
    const until = Date.now() + timeout_ms
    while (Date.now() < until) {
      await Bun.sleep(poll_ms)
      const reply = (await redis.send('GETDEL', [lib_anis_cues.reply_key(id)])) as string | null
      if (reply) return JSON.parse(reply) as lib_anis_cues_reply
    }
    await redis.send('DEL', [lib_anis_cues.request_key(id)])
    return null
  },
}
