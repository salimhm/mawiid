import { createWorkflowChain } from '@voltagent/core';
import { agent_anis } from '@agents/anis';
import { agent_adel_answer } from '@agents/adel';
import { agent_azimuth } from '@agents/azimuth';
import { ai_router } from '@agents/workflow/router';
import { azimuth_catalog_terms } from '@agents/azimuth/catalog/catalog.ai';
import { azimuth_runtime_key, type azimuth_runtime } from '@agents/azimuth/azimuth.run.ai';
import { lib_error } from '@lib/error.lib';
import { lib_tenant_id } from '@lib/tenant.lib';
import {
  schema_ai_workflow_input,
  schema_ai_workflow_result,
  type type_ai_agent_context,
  type type_ai_agent_run,
  type type_ai_question_agent,
  type type_ai_route,
} from '@agents/constant/types';

const ai_agent: Record<type_ai_question_agent, type_ai_agent_run> = {
  anis: agent_anis,
  adel: agent_adel_answer,
  azimuth: agent_azimuth,
};

function ai_workflow_context(state: unknown): type_ai_agent_context | undefined {
  const context = (state as { context?: unknown } | undefined)?.context;
  return context instanceof Map ? context : undefined;
}

export const ai_workflow = createWorkflowChain({
  id: 'ai_workflow',
  name: 'ai workflow',
  purpose: 'Route a meeting question to Anis, Adel or Azimuth and return the answer',
  input: schema_ai_workflow_input,
  result: schema_ai_workflow_result,
})
  .andThen({
    id: 'route',
    execute: async ({ data, state }) => {
      const input = schema_ai_workflow_input.parse(data);
      if (input.tenant_id !== lib_tenant_id()) throw lib_error.forbidden;
      const runtime = ai_workflow_context(state)?.get(azimuth_runtime_key) as azimuth_runtime | undefined;
      const route: type_ai_route = input.addressed
        ? { agent: input.addressed, reason: 'name' }
        : ai_router(input.text, await azimuth_catalog_terms(runtime?.database));
      return { ...input, ...route };
    },
  })
  .andThen({
    id: 'agent',
    execute: async ({ data, state }) => {
      const begin = Date.now();
      const result = await ai_agent[data.agent](
        {
          tenant_id: data.tenant_id,
          meeting_id: data.meeting_id,
          user_id: data.user_id,
          text: data.text,
          request_uid: data.request_uid,
        },
        ai_workflow_context(state),
      );
      return {
        agent: data.agent,
        reason: data.reason,
        text: result.text,
        // Adel answers from the saved flags, without a model: "rules".
        model: result.model ?? process.env.LOCAL_LLM_MODEL ?? 'none',
        latency_ms: Date.now() - begin,
        azimuth: result.azimuth ?? null,
      };
    },
  });
