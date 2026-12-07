import type { Tool } from '@voltagent/core';
import { lib_error } from '@lib/error.lib';
import { ai_profile, type type_ai_profile } from '@ai/profile.ai';
import { ai_tool } from '@tool/index.tool';

// The Tool Broker: a profile sees only the tools its allowlist names, and every tool call is
// checked against that list again, so least privilege holds even when the prompt is ignored.
export const ai_broker = {
  allowed(profile: type_ai_profile, name: string) {
    const tools: readonly string[] = ai_profile[profile]?.tools ?? [];
    return tools.includes(name);
  },

  // Throws when a tool is not allowed for the profile. The caller writes the audit row
  // (agent, profile, tool, denied); the audit chain comes with ai/audit.ai.ts.
  check(profile: type_ai_profile, name: string) {
    if (!ai_broker.allowed(profile, name)) throw lib_error.tool_denied;
  },

  // The tools handed to the model for this profile. Fails closed: a named tool that is not
  // built yet stops the profile instead of silently running with fewer tools.
  tools(profile: type_ai_profile, registry: Partial<Record<string, Tool<any, any>>> = ai_tool) {
    return ai_profile[profile].tools.map((name) => {
      const tool = registry[name];
      if (!tool) throw new Error(`Tool ${name} of profile ${profile} is not registered`);
      return tool;
    });
  },
};
