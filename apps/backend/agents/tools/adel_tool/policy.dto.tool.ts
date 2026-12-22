import { z } from 'zod'
import { enum_adel_detector } from '@agents/constant/types'

// Inputs of Adel's policy_* tools (guideline §7.2, §7.4). The packs are never an argument: they
// come from the call context, so the model can only read the clauses of the loaded packs.
export const dto_tool_policy = {
  list_clauses: z.object({
    detector_ids: z.array(z.enum(enum_adel_detector)).min(1).max(6).describe('The detectors that hit the phrase'),
  }),
}
