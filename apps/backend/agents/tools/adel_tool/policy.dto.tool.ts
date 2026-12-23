import { z } from 'zod'
import { enum_adel_detector } from '@agents/constant/types'

// Inputs of Adel's policy_* tools (guideline §7.2, §7.4). The packs are never an argument: they
// come from the call context, so the model can only read the clauses of the loaded packs.
export const dto_tool_policy = {
  list_clauses: z.object({
    // A built-in detector, or term.<clause_id> for a pack's own words.
    detector_ids: z
      .array(z.union([z.enum(enum_adel_detector), z.string().regex(/^term\.[a-z0-9_.-]{3,80}$/)]))
      .min(1)
      .max(6)
      .describe('The detectors that hit the phrase'),
  }),
}
