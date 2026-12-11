import type { Tool } from '@voltagent/core'
import type { type_ai_tool_name } from '@ai/profile.ai'
import {
  tool_meeting_get_agenda,
  tool_meeting_get_briefing,
  tool_meeting_get_clock,
  tool_meeting_get_goals,
  tool_meeting_get_roster,
  tool_meeting_search_transcript,
} from '@agents/tools/anis_tool/meeting.tool'
import { tool_policy_list_clauses } from '@agents/tools/adel_tool/policy.tool'
import { tool_catalog_describe_view, tool_catalog_list_views } from '@agents/tools/azimuth_tool/catalog.tool'

// Every model-facing tool, by its function name. Each one is added here as it is built
// (agents/tools/<agent>_tool/<group>.tool.ts, the example-tool pattern). A profile that names a tool
// missing from this map cannot start: see ai_broker.tools.
export const ai_tool: Partial<Record<type_ai_tool_name, Tool<any, any>>> = {
  meeting_get_agenda: tool_meeting_get_agenda,
  meeting_get_goals: tool_meeting_get_goals,
  meeting_get_briefing: tool_meeting_get_briefing,
  meeting_search_transcript: tool_meeting_search_transcript,
  meeting_get_roster: tool_meeting_get_roster,
  meeting_get_clock: tool_meeting_get_clock,
  policy_list_clauses: tool_policy_list_clauses,
  catalog_list_views: tool_catalog_list_views,
  catalog_describe_view: tool_catalog_describe_view,
}
