import type { ToolExecuteOptions } from '@voltagent/core'
import { ai_broker } from '@ai/broker.ai'
import { ai_profile, type type_ai_profile } from '@ai/profile.ai'
import type { anis_meeting_scope } from '@module/tenant/anis/anis-meeting.service'

// What a tool knows about its call. It comes from the platform (the agent run), never from the
// model's arguments (guideline §7, "Context").
export type ai_tool_context = {
  profile: type_ai_profile
  user_id: number | null
  scope: anis_meeting_scope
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
    await context.scope.vault.audit.create({
      data: {
        room_id: room.room_id,
        user_id: context.user_id,
        audit_action: allowed ? 'ai.tool.call' : 'ai.tool.denied',
        audit_target: `room_${room.room_uid}`,
        audit_metadata: { room_uid: room.room_uid, agent: ai_profile[context.profile]?.agent ?? null, profile: context.profile, tool, allowed },
      },
    })
  } catch (error) {
    console.error('Could not audit a tool call', room.room_uid, tool, error)
  }
  if (!allowed) return { success: false, error: 'tool-denied' }
  return { success: true, ...context }
}
