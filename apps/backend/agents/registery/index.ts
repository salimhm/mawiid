import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { createProviderRegistry } from 'ai';
import { lib_error } from '@lib/error.lib';

// One provider only: the Qwen3 server on the DGX (vLLM, OpenAI-compatible), reached through
// the SSH tunnel. No cloud provider is registered, so no meeting content can leave the boundary
// through this layer (red line 2). The model id always comes from the environment.
// The services check LOCAL_LLM_* at start (src/lib/env.lib.ts); this file does not import it,
// so tests and the HTTP backend can load it without the model configured.

function ai_env() {
  const base_url = process.env.LOCAL_LLM_BASE_URL;
  const model = process.env.LOCAL_LLM_MODEL;
  if (!base_url || !model) throw lib_error.llm_not_configured;
  return { base_url, model, api_key: process.env.LOCAL_LLM_BASE_API_KEY };
}

function ai_registry_create(env: ReturnType<typeof ai_env>) {
  return createProviderRegistry({
    local: createOpenAICompatible({
      name: 'local',
      baseURL: env.base_url,
      apiKey: env.api_key,
      supportsStructuredOutputs: true,
    }),
  });
}

// Built on first use, and built again if the address or key changes.
let ai_registry: { key: string; registry: ReturnType<typeof ai_registry_create> } | null = null;

export function ai_model() {
  const env = ai_env();
  const key = `${env.base_url}\n${env.api_key ?? ''}`;
  if (ai_registry?.key !== key) ai_registry = { key, registry: ai_registry_create(env) };
  return ai_registry.registry.languageModel(`local:${env.model}`);
}

export function ai_model_id() {
  return ai_env().model;
}
