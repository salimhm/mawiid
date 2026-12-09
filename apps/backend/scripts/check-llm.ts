import { ai_workflow } from '@agents/workflow'

const execution = await ai_workflow.run({
  tenant_id: 'check',
  meeting_id: 'check',
  text: 'Anis, reply with the single word ok.',
  catalog_term: [],
})
console.log('[llm]', execution.status, execution.result)
