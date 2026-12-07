import { z } from 'zod'

// The live answer shape (guideline §6.1). vLLM forces it on the final answer; zod checks it
// again here, then the Citation Check keeps only claims this meeting can back.
export const anis_voice_answer_max = 1200

export const schema_agent_anis_voice = z.object({
  answer: z.string().max(anis_voice_answer_max).describe('Two or three short sentences, in the language of the question'),
  span_ids: z.array(z.string()).max(20).describe('span_id of every phrase the answer relies on'),
  covered: z
    .array(z.object({ goal_id: z.string(), span_ids: z.array(z.string()).min(1) }))
    .max(12)
    .describe('Agenda points the spans show as discussed'),
  uncovered: z
    .array(z.object({ goal_id: z.string(), title: z.string(), evidence: z.literal('no covering span') }))
    .max(12)
    .describe('Agenda points no span covers'),
  not_sure: z.array(z.object({ point: z.string().max(200), reason: z.string().max(200) })).max(6),
})

export type type_agent_anis_voice = z.infer<typeof schema_agent_anis_voice>
