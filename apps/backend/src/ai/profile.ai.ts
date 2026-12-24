// The six profiles on the one local model (guideline §5.2). A profile is a prompt, the tools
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
    // Sampling: book §7.1.
    temperature: 0.1,
    max_tokens: 800,
    // The whole answer, queue and retry included: "Anis answers within 8 s" (sprint plan).
    timeout_ms: 8_000,
    priority: 0,
  },
  // Cue words proposed while someone writes an agenda. A person is waiting, a live question first.
  anis_cues: {
    agent: 'anis',
    tools: [],
    temperature: 0.1,
    max_tokens: 200,
    timeout_ms: 8_000,
    priority: 1,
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
    temperature: 0.1,
    max_tokens: 2_000,
    // The whole draft, all chunks: the transcript is sealed 15 s after the room closes and the
    // recap must be ready within 60 s of the end (sprint plan).
    timeout_ms: 40_000,
    priority: 3,
  },
} as const satisfies Record<string, ai_profile_config>;

export type type_ai_profile = keyof typeof ai_profile;

// Temperature, token limit and timeout are deployment config, not part of the agents
// (architecture §10). The values above are defaults; each can be set per install, e.g.
// AI_ANIS_VOICE_TEMPERATURE=0.1, AI_ANIS_SCRIBE_TIMEOUT_MS=180000.
function ai_env_number(name: string, fallback: number, min: number, max: number) {
  const raw = process.env[name]
  if (raw === undefined || raw.trim() === '') return fallback
  const value = Number(raw)
  return Number.isFinite(value) && value >= min && value <= max ? value : fallback
}

export function ai_profile_settings(profile: type_ai_profile) {
  const config = ai_profile[profile]
  const prefix = `AI_${profile.toUpperCase()}_`
  return {
    temperature: ai_env_number(`${prefix}TEMPERATURE`, config.temperature, 0, 2),
    max_tokens: ai_env_number(`${prefix}MAX_TOKENS`, config.max_tokens, 1, 16_384),
    timeout_ms: ai_env_number(`${prefix}TIMEOUT_MS`, config.timeout_ms, 1_000, 600_000),
  }
}
