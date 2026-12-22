import { z } from 'zod'
import { anis_search_limit_max } from '@module/tenant/anis/anis-meeting.service'

// Inputs of the meeting_* tools (guideline §7.1, §7.4). The room is never an argument.
export const dto_tool_meeting = {
  none: z.object({}),
  search_transcript: z.object({
    query: z.string().min(2).max(200).describe('Words to look for, in any language'),
    from_ms: z.number().int().min(0).optional().describe('Start of the window, in meeting milliseconds'),
    to_ms: z.number().int().min(0).optional().describe('End of the window, in meeting milliseconds'),
    limit: z.number().int().min(1).max(anis_search_limit_max).optional().describe('How many spans to return, at most 20'),
  }),
}
