// The five profiles on the one local model (guideline §5.2). A profile is a prompt, the tools
// the model may see, an output schema and these limits. Writes (recap, action, flag) are not
// model tools: the platform runs them after the schema and Citation Check (§5.2, §7).

export const ai_agent = ['anis', 'adel', 'azimuth'] as const;
export type type_ai_agent = (typeof ai_agent)[number];

export const ai_tool_name = [
  'meeting_get_agenda',
  'meeting_get_goals',
  'meeting_get_briefing',
  'meeting_search_transcript',
  'meeting_get_roster',
  'meeting_get_clock',
  'policy_list_clauses',
  'catalog_list_views',
  'catalog_describe_view',
] as const;
export type type_ai_tool_name = (typeof ai_tool_name)[number];

type ai_profile_config = {
  agent: type_ai_agent;
  tools: readonly type_ai_tool_name[];
  temperature: number;
  max_tokens: number;
  timeout_ms: number;
  // Lower runs first in the agents service queue (§5.5): a person waiting comes first.
  priority: number;
};

export const ai_profile = {
  anis_voice: {
    agent: 'anis',
    tools: [
      'meeting_get_agenda',
      'meeting_get_goals',
      'meeting_get_briefing',
      'meeting_search_transcript',
      'meeting_get_roster',
      'meeting_get_clock',
    ],
    temperature: 0.2,
    max_tokens: 600,
    timeout_ms: 15_000,
    priority: 0,
  },
  adel_explainer: {
    agent: 'adel',
    tools: ['policy_list_clauses'],
    temperature: 0,
    max_tokens: 200,
    timeout_ms: 10_000,
    priority: 1,
  },
  azimuth_planner: {
    agent: 'azimuth',
    tools: ['catalog_list_views', 'catalog_describe_view'],
    temperature: 0,
    max_tokens: 300,
    timeout_ms: 15_000,
    priority: 2,
  },
  azimuth_speaker: {
    agent: 'azimuth',
    tools: [],
    temperature: 0.2,
    max_tokens: 300,
    timeout_ms: 10_000,
    priority: 2,
  },
  anis_scribe: {
    agent: 'anis',
    tools: ['meeting_search_transcript', 'meeting_get_goals', 'meeting_get_roster'],
    temperature: 0.2,
    max_tokens: 1_500,
    // Per 10-minute chunk of the transcript.
    timeout_ms: 120_000,
    priority: 3,
  },
} as const satisfies Record<string, ai_profile_config>;

export type type_ai_profile = keyof typeof ai_profile;
