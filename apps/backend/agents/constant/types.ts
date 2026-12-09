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
