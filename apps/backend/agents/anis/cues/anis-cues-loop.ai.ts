import type { RedisClient } from 'bun'
import type { LanguageModel } from 'ai'
import { ai_error_name } from '@ai/log.ai'
import { ai_metrics } from '@ai/metrics.ai'
import { ai_profile } from '@ai/profile.ai'
import type { ai_slots } from '@ai/slots.ai'
import { ai_model_id } from '@agents/registery'
import { agent_anis_cues, type anis_cues_input } from '@agents/anis/cues/anis-cues.agent'
import { lib_anis_cues, type lib_anis_cues_reply } from '@lib/anis-cues.lib'

const cues_per_pass = 3

// The agents service's side of POST /anis/cues: only this process calls the model. The web server
// leaves a request in Redis for a few seconds and waits for the reply.
export function create_cues_loop(redis: RedisClient, options: { slots?: ai_slots; model?: LanguageModel; model_id?: string } = {}) {
  async function answer(id: string) {
    // Taken once, and gone from Redis: the text does not stay there.
    const text = (await redis.send('GETDEL', [lib_anis_cues.request_key(id)])) as string | null
    // The person has stopped waiting.
    if (!text) return
    const input = JSON.parse(text) as anis_cues_input
    const started = Date.now()
    const call = () => agent_anis_cues(input, { model: options.model })
    const result = options.slots ? await options.slots.run(ai_profile.anis_cues.priority, call) : await call()
    // The reason and the error's name only (red line 11).
    if (!result.success) console.error('Anis cues failed', result.reason, ai_error_name(result.error))
    const outcome = result.success ? 'answered' : result.reason
    const reply: lib_anis_cues_reply = {
      outcome,
      cues: result.success ? result.cues : [],
      model: options.model_id ?? ai_model_id(),
      tokens_in: result.success ? result.tokens_in : 0,
      tokens_out: result.success ? result.tokens_out : 0,
      latency_ms: Date.now() - started,
    }
    ai_metrics.cues(outcome)
    await redis.send('SET', [lib_anis_cues.reply_key(id), JSON.stringify(reply), 'EX', String(lib_anis_cues.ttl_seconds)])
  }

  return {
    async tick() {
      const ids: string[] = []
      while (ids.length < cues_per_pass) {
        const id = (await redis.send('RPOP', [lib_anis_cues.queue_key])) as string | null
        if (!id) break
        ids.push(id)
      }
      await Promise.all(ids.map((id) => answer(id).catch((error) => console.error('Anis cues failed for a request', ai_error_name(error)))))
      return ids.length
    },
  }
}
