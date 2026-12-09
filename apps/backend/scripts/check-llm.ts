import '@lib/env.lib'
import { generateText } from 'ai'
import { ai_model } from '@agents/registery'
import { ai_workflow } from '@agents/workflow'
import { lib_tenant_id } from '@lib/tenant.lib'

// bun run llm:check              Qwen3 answers a plain prompt (no meeting needed).
// bun run llm:check <room_uid>   the whole workflow: router → Anis → Qwen3, on that room's vault.
const room_uid = process.argv[2]

if (!room_uid) {
  const begin = Date.now()
  const result = await generateText({ model: ai_model(), prompt: 'Reply with the single word ok.' })
  console.log('[llm] model', { text: result.text, model: process.env.LOCAL_LLM_MODEL, latency_ms: Date.now() - begin })
} else {
  const execution = await ai_workflow.run({
    tenant_id: lib_tenant_id(),
    meeting_id: room_uid,
    text: 'Anis, did we cover the agenda?',
    catalog_term: [],
  })
  console.log('[llm]', execution.status, execution.result)
}
process.exit(0)
