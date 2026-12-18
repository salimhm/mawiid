import { createWorkflowChain } from '@voltagent/core';
import { agent_anis } from '@agents/anis';
import { agent_adel_answer } from '@agents/adel';
import { agent_azimuth } from '@agents/azimuth';
import { ai_router } from '@agents/workflow/router';
import {
  schema_ai_workflow_input,
  schema_ai_workflow_result,
  type type_ai_question_agent,
  type type_ai_agent_run,
} from '@agents/constant/types';

const ai_agent: Record<type_ai_question_agent, type_ai_agent_run> = {
  anis: agent_anis,
  adel: agent_adel_answer,
  azimuth: agent_azimuth,
};

export const ai_workflow = createWorkflowChain({
  id: 'ai_workflow',
  name: 'ai workflow',
  purpose: 'Route a meeting question to Anis, Adel or Azimuth and return the answer',
  input: schema_ai_workflow_input,
  result: schema_ai_workflow_result,
})
  .andThen({
    id: 'route',
    execute: async ({ data }) => ({ ...data, ...ai_router(data.text, data.catalog_term) }),
  })
  .andThen({
    id: 'agent',
    execute: async ({ data }) => {
      const begin = Date.now();
      const result = await ai_agent[data.agent]({
        tenant_id: data.tenant_id,
        meeting_id: data.meeting_id,
        text: data.text,
      });
      return {
        agent: data.agent,
        reason: data.reason,
        text: result.text,
        // Adel answers from the saved flags, without a model: "rules".
        model: result.model ?? process.env.LOCAL_LLM_MODEL!,
        latency_ms: Date.now() - begin,
      };
    },
  });
