import { Agent } from '@voltagent/core'
import { Output, type LanguageModel } from 'ai'
import { ai_broker } from '@ai/broker.ai'
import { ai_model } from '@agents/registery'
import { ai_profile_settings } from '@ai/profile.ai'
import { ai_tool_context_map, type ai_tool_context } from '@agents/tools/utils'
import { prompt_agent_anis_voice } from '@agents/anis/voice/anis-voice.prompt.agent'
import { schema_agent_anis_voice, type type_agent_anis_voice } from '@agents/constant/types'
import { ai_agent_logger } from '@ai/log.ai'

// A few tool rounds, then the schema-forced answer (guideline §11.2, challenge 6).
const anis_voice_max_steps = 6

export type agent_anis_voice_result =
  | { success: true; data: type_agent_anis_voice; tokens_in: number; tokens_out: number }
  | { success: false; reason: 'timeout' | 'invalid' | 'error'; error: unknown }

// One live question, answered by Qwen3 with the anis_voice profile: its prompt, its tools only
// (the Tool Broker) and its output schema. No conversation memory: each call starts fresh from
// the room's vault (red line 1). The model can be passed in for tests.
export async function agent_anis_voice(
  question: string,
  context: Omit<ai_tool_context, 'profile'>,
  options: { model?: LanguageModel; timeout_ms?: number } = {},
): Promise<agent_anis_voice_result> {
  const profile = ai_profile_settings('anis_voice')
  const agent = new Agent({
    name: 'Anis',
    instructions: prompt_agent_anis_voice,
    model: options.model ?? ai_model(),
    tools: ai_broker.tools('anis_voice'),
    memory: false,
    // No meeting text in logs (red line 11): VoltAgent's default logger writes error messages.
    logger: ai_agent_logger(),
  })
  try {
    const result = await agent.generateText(question, {
      context: ai_tool_context_map({ ...context, profile: 'anis_voice' }),
      output: Output.object({ schema: schema_agent_anis_voice }),
      temperature: profile.temperature,
      maxOutputTokens: profile.max_tokens,
      maxSteps: anis_voice_max_steps,
      // One retry, then not_sure (guideline §11.2, challenge 6): a person is waiting.
      maxRetries: 1,
      abortSignal: AbortSignal.timeout(options.timeout_ms ?? profile.timeout_ms),
    })
    const parsed = schema_agent_anis_voice.safeParse(result.output)
    if (!parsed.success) return { success: false, reason: 'invalid', error: parsed.error }
    return {
      success: true,
      data: parsed.data,
      tokens_in: result.usage?.inputTokens ?? 0,
      tokens_out: result.usage?.outputTokens ?? 0,
    }
  } catch (error) {
    const name = (error as { name?: string })?.name
    const timeout = name === 'TimeoutError' || name === 'AbortError' || String(error).includes('aborted')
    // The model answered, but not in the schema.
    const invalid = name === 'AI_NoObjectGeneratedError' || String(error).includes('did not match schema')
    return { success: false, reason: timeout ? 'timeout' : invalid ? 'invalid' : 'error', error }
  }
}
