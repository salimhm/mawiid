import type { ToolExecuteOptions } from '@voltagent/core'
import { ai_broker } from '@ai/broker.ai'
import { ai_profile, type type_ai_profile } from '@ai/profile.ai'
import { ai_audit_append } from '@ai/audit.ai'
import type { anis_meeting_scope } from '@module/tenant/anis/anis-meeting.service'
import type { type_adel_pack } from '@agents/constant/types'

// What a tool knows about its call. It comes from the platform (the agent run), never from the
// model's arguments (guideline §7, "Context").
export type ai_tool_context = {
  profile: type_ai_profile
  user_id: number | null
  scope: anis_meeting_scope
  // Adel only: the packs this install loaded (policy_list_clauses reads them).
  adel_packs?: readonly type_adel_pack[]
}

export function ai_tool_context_map(context: ai_tool_context) {
  return new Map<string, unknown>([['mawiid', context]])
}

type ai_tool_check = ({ success: true } & ai_tool_context) | { success: false; error: 'tool-denied' | 'no-context' }

// Every tool starts here: the Tool Broker checks the profile again, and each call is audited
// with ids only (agent, profile, tool, allowed). No content goes in the audit.
export async function lib_tool_check_context(options: ToolExecuteOptions | undefined, tool: string): Promise<ai_tool_check> {
  const context = (options?.context as Map<string, unknown> | undefined)?.get('mawiid') as ai_tool_context | undefined
  if (!context?.scope) return { success: false, error: 'no-context' }
  const allowed = ai_broker.allowed(context.profile, tool)
  const { room } = context.scope
  try {
    await ai_audit_append(context.scope.vault, {
      room_id: room.room_id,
      room_uid: room.room_uid,
      user_id: context.user_id,
      agent: ai_profile[context.profile]?.agent ?? 'router',
      action: allowed ? 'ai.tool.call' : 'ai.tool.denied',
      metadata: { profile: context.profile, tool, allowed },
    })
  } catch (error) {
    console.error('Could not audit a tool call', room.room_uid, tool, error)
  }
  if (!allowed) return { success: false, error: 'tool-denied' }
  return { success: true, ...context }
}
