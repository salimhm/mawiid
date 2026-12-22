import '@lib/env.lib'
import { generateText } from 'ai'
import { ai_model } from '@agents/registery'
import { ai_workflow } from '@agents/workflow'
import { lib_tenant_id } from '@lib/tenant.lib'

// bun run llm:check              Qwen3 answers a plain prompt (no meeting needed).
// bun run llm:check <room_uid>   the whole workflow: router → Anis → Qwen3, on that room's vault.
const room_uid = process.argv[2]

// A short reason instead of the SDK's long stack trace.
function check_llm_reason(error: unknown) {
  const last = (error as { lastError?: unknown })?.lastError ?? error
  const status = (last as { statusCode?: number })?.statusCode
  const url = (last as { url?: string })?.url ?? process.env.MODEL_GATEWAY_URL
  if (String(last).includes('ECONNREFUSED') || String(last).includes('Unable to connect'))
    return `nothing answers at ${url}. Start the model server or open the SSH tunnel to the DGX.`
  if (status === 404) return `${url} answered 404: MODEL_GATEWAY_URL should end in /v1, and SERVED_MODEL_NAME must be an id from GET /v1/models.`
  if (status === 401 || status === 403) return `the model server refused the key (${status}): check LOCAL_LLM_BASE_API_KEY.`
  return (last as { message?: string })?.message ?? String(last)
}

if (!room_uid) {
  const begin = Date.now()
  try {
    const result = await generateText({ model: ai_model(), prompt: 'Reply with the single word ok.', maxRetries: 0 })
    console.log('[llm] model', { text: result.text, model: process.env.SERVED_MODEL_NAME, latency_ms: Date.now() - begin })
  } catch (error) {
    console.error(`[llm] failed: ${check_llm_reason(error)}`)
    console.error(`[llm] MODEL_GATEWAY_URL=${process.env.MODEL_GATEWAY_URL} SERVED_MODEL_NAME=${process.env.SERVED_MODEL_NAME}`)
    process.exit(1)
  }
} else {
  const execution = await ai_workflow.run({
    tenant_id: lib_tenant_id(),
    meeting_id: room_uid,
    text: 'Anis, did we cover the agenda?',
    user_id: null,
    addressed: null,
    request_uid: null,
  })
  console.log('[llm]', execution.status, execution.result)
}
process.exit(0)
