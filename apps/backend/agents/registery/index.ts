import '@lib/env.lib';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { createProviderRegistry } from 'ai';

export const ai_registry = createProviderRegistry({
  local: createOpenAICompatible({
    name: 'local',
    baseURL: process.env.LOCAL_LLM_BASE_URL!,
    apiKey: process.env.LOCAL_LLM_BASE_API_KEY,
    supportsStructuredOutputs: true,
  }),
});

export function ai_model() {
  return ai_registry.languageModel(`local:${process.env.LOCAL_LLM_MODEL!}`);
}
