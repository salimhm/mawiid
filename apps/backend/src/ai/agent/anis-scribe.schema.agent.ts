import { z } from 'zod'

// What Scribe returns for one chunk. The platform builds the recap draft shape from the
// chunks (guideline §6.1): uncovered goals and contributors come from code, not the model.
const line = z.string().min(1).max(300)
const spans = z.array(z.string()).min(1).max(20)

export const schema_agent_anis_scribe = z.object({
  summary: z.array(z.object({ text: line, span_ids: spans })).max(8),
  decisions: z.array(z.object({ text: line, span_ids: spans })).max(8),
  action_items: z
    .array(
      z.object({
        text: line,
        proposed_owner_user_id: z.number().int().nullable(),
        due: z.string().max(40).nullable(),
        span_ids: spans,
      }),
    )
    .max(8),
})

export type type_agent_anis_scribe = z.infer<typeof schema_agent_anis_scribe>
