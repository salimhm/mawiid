import { createTool } from '@voltagent/core'
import { service_anis_meeting } from '@module/tenant/anis/anis-meeting.service'
import { dto_tool_meeting } from '@agents/tools/anis_tool/meeting.dto.tool'
import { lib_tool_check_context } from '@agents/tools/utils'

// A person's own private agenda joins the meeting's only when Anis Voice answers that person's
// question. The Scribe and shared reads never see a private agenda.
function meeting_asker(context: { profile: string; user_id: number | null }) {
  return context.profile === 'anis_voice' ? context.user_id : null
}

// Anis's read-only tools (guideline §7.1). Thin wrappers: the service does the work, the
// context check runs the Tool Broker and the audit. None of them can write.

export const tool_meeting_get_agenda = createTool({
  name: 'meeting_get_agenda',
  description: "The meeting's agenda points with the Clerk's state (open, touched, covered) and the span_ids that covered each. Points with private: true are the asker's own private agenda (ids start with mine:).",
  parameters: dto_tool_meeting.none,
  execute: async (_input, options) => {
    const context = await lib_tool_check_context(options, 'meeting_get_agenda')
    if (!context.success) return context
    return await service_anis_meeting.agenda(context.scope, meeting_asker(context))
  },
})

export const tool_meeting_get_goals = createTool({
  name: 'meeting_get_goals',
  description: 'The goals of the meeting (the points marked critical), each with a goal_id to cite and its state.',
  parameters: dto_tool_meeting.none,
  execute: async (_input, options) => {
    const context = await lib_tool_check_context(options, 'meeting_get_goals')
    if (!context.success) return context
    return await service_anis_meeting.goals(context.scope, meeting_asker(context))
  },
})

export const tool_meeting_get_briefing = createTool({
  name: 'meeting_get_briefing',
  description: "The host's brief: the goal of the meeting and its planned length in minutes.",
  parameters: dto_tool_meeting.none,
  execute: async (_input, options) => {
    const context = await lib_tool_check_context(options, 'meeting_get_briefing')
    if (!context.success) return context
    return await service_anis_meeting.briefing(context.scope, meeting_asker(context))
  },
})

export const tool_meeting_search_transcript = createTool({
  name: 'meeting_search_transcript',
  description: 'Find phrases of this meeting that match the words of the query. Each span has a span_id to cite.',
  parameters: dto_tool_meeting.search_transcript,
  execute: async (input, options) => {
    const context = await lib_tool_check_context(options, 'meeting_search_transcript')
    if (!context.success) return context
    return await service_anis_meeting.search_transcript(context.scope, input)
  },
})

export const tool_meeting_get_roster = createTool({
  name: 'meeting_get_roster',
  description: 'The people of this meeting: user_id, speaker_label (as in spans), display name, role, and in_room (in the meeting now; false if they left or never came).',
  parameters: dto_tool_meeting.none,
  execute: async (_input, options) => {
    const context = await lib_tool_check_context(options, 'meeting_get_roster')
    if (!context.success) return context
    return await service_anis_meeting.roster(context.scope)
  },
})

export const tool_meeting_get_clock = createTool({
  name: 'meeting_get_clock',
  description: 'Meeting time from the server: start, minutes elapsed, planned minutes and minutes left.',
  parameters: dto_tool_meeting.none,
  execute: async (_input, options) => {
    const context = await lib_tool_check_context(options, 'meeting_get_clock')
    if (!context.success) return context
    return await service_anis_meeting.clock(context.scope)
  },
})
