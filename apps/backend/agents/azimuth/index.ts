import type { type_ai_agent_run } from '@agents/constant/types'
import { azimuth_answer, azimuth_runtime_key, type azimuth_runtime } from '@agents/azimuth/azimuth.run.ai'
import { azimuth_language, azimuth_not_sure_reason, azimuth_refusal_text } from '@agents/azimuth/answer/answer.ai'

export const agent_azimuth: type_ai_agent_run = async (input, context) => {
  const runtime = context?.get(azimuth_runtime_key) as azimuth_runtime | undefined
  if (!runtime || !input.request_uid || runtime.query.azimuth_query_uid !== input.request_uid) {
    const language = azimuth_language(input.text)
    const answer = azimuth_refusal_text('not_sure', language, { reason: azimuth_not_sure_reason('unavailable', language) })
    return {
      text: answer,
      model: 'none',
      azimuth: {
        answer,
        view_id: null,
        grant_id: null,
        query_id: null,
        row_count: 0,
        masked_columns: [],
        span: 'none',
        refusal: 'not_sure',
        view_title: null,
        status: 'failed',
        outcome: 'unavailable',
      },
    }
  }
  const result = await azimuth_answer(input, runtime)
  return { text: result.reply.answer, model: result.model, azimuth: result.reply }
}
