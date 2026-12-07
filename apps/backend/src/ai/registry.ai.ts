import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { createProviderRegistry } from 'ai';
import { lib_error } from '@lib/error.lib';

// One provider only: the Qwen3 server on the DGX (vLLM, OpenAI-compatible), reached through
// the SSH tunnel. No cloud provider is registered, so no meeting content can leave the boundary
// through this layer (red line 2). The model id always comes from the environment.

function ai_env() {
  const base_url = process.env.LOCAL_LLM_BASE_URL;
  const model = process.env.LOCAL_LLM_MODEL;
  if (!base_url || !model) throw lib_error.llm_not_configured;
  return { base_url, model, api_key: process.env.LOCAL_LLM_API_KEY };
}

function ai_registry_create() {
  const env = ai_env();
  return createProviderRegistry({
    local: createOpenAICompatible({
      name: 'local',
      baseURL: env.base_url,
      apiKey: env.api_key,
      supportsStructuredOutputs: true,
    }),
  });
}

// Built on first use, so the HTTP backend can import this module without LOCAL_LLM_* set.
let ai_registry: ReturnType<typeof ai_registry_create> | null = null;

export function ai_model() {
  ai_registry ??= ai_registry_create();
  return ai_registry.languageModel(`local:${ai_env().model}`);
}

export function ai_model_id() {
  return ai_env().model;
}
