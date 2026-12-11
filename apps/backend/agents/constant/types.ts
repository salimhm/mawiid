import { z } from 'zod';

export const enum_ai_agent = ['anis', 'adel', 'azimuth'] as const;
export const enum_ai_question_agent = ['anis', 'azimuth'] as const;
export const enum_ai_route_reason = ['name', 'meeting_scope', 'catalog', 'default'] as const;

export type type_ai_agent = (typeof enum_ai_agent)[number];
export type type_ai_question_agent = (typeof enum_ai_question_agent)[number];
export type type_ai_route_reason = (typeof enum_ai_route_reason)[number];

export const ai_router_name = [
  { agent: 'anis', pattern: /\banis\b|أنيس/i },
  { agent: 'azimuth', pattern: /\bazimuth\b|أزيموت/i },
] as const;

export const ai_router_meeting_scope = [
  /\b(agenda|goals?|briefing|objectifs?|ordre du jour|did we (cover|forget|miss)|have we covered|avons-nous (couvert|oublié))\b/i,
  /جدول الأعمال|الأهداف|الأجندة|واش نسينا|هل غطينا/,
];

export type type_ai_route = {
  agent: type_ai_question_agent;
  reason: type_ai_route_reason;
};

export type type_ai_agent_input = {
  tenant_id: string;
  meeting_id: string;
  text: string;
};

export type type_ai_agent_run = (input: type_ai_agent_input) => Promise<{ text: string }>;

export const schema_ai_workflow_input = z.object({
  tenant_id: z.string().min(1),
  meeting_id: z.string().min(1),
  text: z.string().min(1),
  catalog_term: z.array(z.string()).default([]),
});

export const schema_ai_workflow_result = z.object({
  agent: z.enum(enum_ai_question_agent),
  reason: z.enum(enum_ai_route_reason),
  text: z.string(),
  model: z.string(),
  latency_ms: z.number(),
});

export type type_ai_workflow_input = z.infer<typeof schema_ai_workflow_input>;
export type type_ai_workflow_result = z.infer<typeof schema_ai_workflow_result>;

export const schema_ai_watch_workflow_input = z.object({
  tenant_id: z.string().min(1),
  meeting_id: z.string().min(1),
  span_id: z.string().min(1),
  text: z.string().min(1),
});

export const schema_ai_watch_workflow_result = z.object({
  span_id: z.string(),
  text: z.string(),
  model: z.string(),
  latency_ms: z.number(),
});

export type type_ai_watch_workflow_input = z.infer<typeof schema_ai_watch_workflow_input>;
export type type_ai_watch_workflow_result = z.infer<typeof schema_ai_watch_workflow_result>;

// ---------------------------------------------------------------- Anis

// The language Anis answers in and writes recaps in, unless the person asks for another one.
// A setting per install: ANIS_LANGUAGE (a language name, e.g. English, French), English by default.
export function anis_language() {
  const value = process.env.ANIS_LANGUAGE?.trim() ?? ''
  return /^[\p{L} ()-]{2,40}$/u.test(value) ? value : 'English'
}

// The live answer shape (guideline §6.1). vLLM forces it on the final answer; zod checks it
// again here, then the Citation Check keeps only claims this meeting can back.
export const anis_voice_answer_max = 1200

export const schema_agent_anis_voice = z.object({
  answer: z.string().max(anis_voice_answer_max).describe('Two or three short sentences, in the language of the question'),
  span_ids: z.array(z.string()).max(20).describe('span_id of every phrase the answer relies on'),
  covered: z
    .array(z.object({ goal_id: z.string(), span_ids: z.array(z.string()).min(1) }))
    .max(12)
    .describe('Agenda points whose state is covered, with the spans that covered them'),
  uncovered: z
    .array(z.object({ goal_id: z.string(), title: z.string(), evidence: z.literal('no covering span') }))
    .max(12)
    .describe('Agenda points whose state is not covered (open or only touched)'),
  not_sure: z.array(z.object({ point: z.string().max(200), reason: z.string().max(200) })).max(6),
})

export type type_agent_anis_voice = z.infer<typeof schema_agent_anis_voice>

// What Scribe returns for one chunk. The platform builds the recap draft shape from the
// chunks (guideline §6.1): uncovered goals and contributors come from code, not the model.
const anis_scribe_line = z.string().min(1).max(300)
const anis_scribe_spans = z.array(z.string()).min(1).max(20)

export const schema_agent_anis_scribe = z.object({
  // At least one line: with the schema forced, vLLM often lets Qwen3 close an optional list at
  // once ("summary": [ ]), even when the part has phrases. A chunk always has phrases.
  summary: z.array(z.object({ text: anis_scribe_line, span_ids: anis_scribe_spans })).min(1).max(8),
  decisions: z.array(z.object({ text: anis_scribe_line, span_ids: anis_scribe_spans })).max(8),
  action_items: z
    .array(
      z.object({
        text: anis_scribe_line,
        proposed_owner_user_id: z.number().int().nullable(),
        due: z.string().max(40).nullable(),
        span_ids: anis_scribe_spans,
      }),
    )
    .max(8),
})

export type type_agent_anis_scribe = z.infer<typeof schema_agent_anis_scribe>
