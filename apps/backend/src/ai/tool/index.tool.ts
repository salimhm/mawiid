import type { Tool } from '@voltagent/core';
import type { type_ai_tool_name } from '@ai/profile.ai';

// Every model-facing tool, by its function name. Each one is added here as it is built
// (ai/tool/<group>/<group>.tool.ts, the example-tool pattern). A profile that names a tool
// missing from this map cannot start: see ai_broker.tools.
export const ai_tool: Partial<Record<type_ai_tool_name, Tool<any, any>>> = {};
