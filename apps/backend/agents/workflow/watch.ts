import { createWorkflowChain } from '@voltagent/core';
import { agent_adel } from '@agents/adel';
import {
  schema_ai_watch_workflow_input,
  schema_ai_watch_workflow_result,
} from '@agents/constant/types';

export const ai_watch_workflow = createWorkflowChain({
  id: 'ai_watch_workflow',
  name: 'ai watch workflow',
  purpose: 'Send each finished transcript span to Adel to catch red flags',
  input: schema_ai_watch_workflow_input,
  result: schema_ai_watch_workflow_result,
}).andThen({
  id: 'adel',
  execute: async ({ data }) => {
    const begin = Date.now();
    const result = await agent_adel({
      tenant_id: data.tenant_id,
      meeting_id: data.meeting_id,
      text: data.text,
    });
    return {
      span_id: data.span_id,
      text: result.text,
      model: process.env.LOCAL_LLM_MODEL!,
      latency_ms: Date.now() - begin,
    };
  },
});
