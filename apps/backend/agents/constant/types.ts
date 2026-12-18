import { z } from 'zod';

export const enum_ai_agent = ['anis', 'adel', 'azimuth'] as const;
export const enum_ai_question_agent = ['anis', 'adel', 'azimuth'] as const;
export const enum_ai_route_reason = ['name', 'meeting_scope', 'catalog', 'compliance', 'default'] as const;

export type type_ai_agent = (typeof enum_ai_agent)[number];
export type type_ai_question_agent = (typeof enum_ai_question_agent)[number];
export type type_ai_route_reason = (typeof enum_ai_route_reason)[number];

export const ai_router_name = [
  { agent: 'anis', pattern: /\banis\b|أنيس/i },
  { agent: 'adel', pattern: /\badel\b|عادل/i },
  { agent: 'azimuth', pattern: /\bazimuth\b|أزيموت/i },
] as const;

export const ai_router_meeting_scope = [
  /\b(agenda|goals?|briefing|objectifs?|ordre du jour|did we (cover|forget|miss)|have we covered|avons-nous (couvert|oublié))\b/i,
  /جدول الأعمال|الأهداف|الأجندة|واش نسينا|هل غطينا/,
];

// Book §7.4 step 4: "are we allowed", "what did Adel flag" (and "are we compliant?", §7.2) go
// to Adel. French uses letter lookarounds (u flag): \b does not see é as a letter.
export const ai_router_compliance = [
  /\b(are we (allowed|compliant)|is (this|that|it) (allowed|compliant)|can we (legally )?(say|share|record|send) th(is|at)|complian(ce|t))\b/i,
  /(?<!\p{L})(sommes-nous conformes?|est-ce (autorisé|permis|conforme)|a-t-on le droit|avons-nous le droit|on a le droit|conformité)(?!\p{L})/iu,
  /واش مسموح|واش عندنا الحق|هل (هذا )?مسموح|هل يحق لنا|هل نحن ملتزمون|الامتثال|المطابقة/,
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

// model: the model that answered, when it is not LOCAL_LLM_MODEL ("rules" for an answer built by code).
export type type_ai_agent_run = (input: type_ai_agent_input) => Promise<{ text: string; model?: string }>;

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
    .describe('Agenda points the spans show as discussed'),
  uncovered: z
    .array(z.object({ goal_id: z.string(), title: z.string(), evidence: z.literal('no covering span') }))
    .max(12)
    .describe('Agenda points no span covers'),
  not_sure: z.array(z.object({ point: z.string().max(200), reason: z.string().max(200) })).max(6),
})

export type type_agent_anis_voice = z.infer<typeof schema_agent_anis_voice>

// What Scribe returns for one chunk. The platform builds the recap draft shape from the
// chunks (guideline §6.1): uncovered goals and contributors come from code, not the model.
const anis_scribe_line = z.string().min(1).max(300)
const anis_scribe_spans = z.array(z.string()).min(1).max(20)

export const schema_agent_anis_scribe = z.object({
  summary: z.array(z.object({ text: anis_scribe_line, span_ids: anis_scribe_spans })).max(8),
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

// ---------------------------------------------------------------- Adel

// The packs Adel can load (guideline §6.2). hipaa and hds are hooks only in MVP1: the loader
// knows their names and refuses them until their content exists.
export const enum_adel_pack = ['gdpr', 'dora', 'nis2', 'hipaa', 'hds'] as const
export const enum_adel_pack_ready = ['gdpr', 'dora', 'nis2'] as const
export const enum_adel_severity = ['info', 'watch', 'high'] as const
// Every detector a pack clause can name (agents/adel/detect). Rules, no model.
export const enum_adel_detector = [
  'email',
  'phone',
  'iban',
  'card',
  'ma_cin',
  'health_terms_fr',
  'health_terms_en',
  'health_terms_ar',
  'payment_terms_fr',
  'payment_terms_en',
  'payment_terms_ar',
  // A password, API key, private key or access token said aloud.
  'secret',
  // Security incidents (NIS2, GDPR breach) and ICT outages and third-party failures (DORA).
  'security_incident_fr',
  'security_incident_en',
  'security_incident_ar',
  'ict_disruption_fr',
  'ict_disruption_en',
  'ict_disruption_ar',
] as const

export type type_adel_pack_name = (typeof enum_adel_pack)[number]
export type type_adel_severity = (typeof enum_adel_severity)[number]
export type type_adel_detector = (typeof enum_adel_detector)[number]

// A term hit names its clause: term.<clause_id>. The pack's own words are a detector of their own.
export type type_adel_detector_id = type_adel_detector | `term.${string}`
export function adel_term_detector(clause_id: string): `term.${string}` {
  return `term.${clause_id}`
}

// Adel's sentence (red line 4) and the longest line the host reads.
export const adel_statement = 'this pack flags this clause'
export const adel_note_max = 200

// One clause (book §12). The pilot clauses carry their own words (terms): on the pilot, those
// lexicons are Adel's detectors. A clause may also name the built-in detectors (agents/adel/detect)
// for a later pack. host_line is the line the host reads when the model's line is not kept.
// participant_visible must be false: flags go to the host and the moderators only, and nothing
// yet shows a flag to the participants, so a pack asking for it is refused, not half-served.
export const schema_adel_clause = z
  .object({
    clause_id: z.string().regex(/^[a-z0-9_.-]{3,80}$/),
    title: z.string().min(1).max(200).optional(),
    severity: z.enum(enum_adel_severity),
    terms: z.array(z.string().trim().min(2).max(80)).max(200).default([]),
    detectors: z.array(z.enum(enum_adel_detector)).default([]),
    host_line: z.string().trim().min(1).max(adel_note_max),
    participant_visible: z.literal(false),
  })
  .refine((clause) => clause.terms.length + clause.detectors.length > 0, { message: 'a clause needs terms or detectors' })

// A pack file (one JSON file per pack, signed with Ed25519 next to it: <pack>.json.sig).
export const schema_adel_pack = z
  .object({
    // pack.gdpr, pack.dora, pack.nis2, or a client overlay: pack.custom.<tenant>.
    pack_id: z.string().regex(/^pack\.(?:custom\.)?[a-z0-9_]+$/),
    pack_version: z.string().min(1).max(40),
    forbids_sentiment: z.boolean(),
    clauses: z.array(schema_adel_clause).min(1),
  })
  .refine((pack) => new Set(pack.clauses.map((clause) => clause.clause_id)).size === pack.clauses.length, {
    message: 'clause_id must be unique in a pack',
  })

export type type_adel_pack = z.infer<typeof schema_adel_pack>
export type type_adel_clause = type_adel_pack['clauses'][number]

// What the Explainer (Qwen3, profile adel_explainer) returns for one detector hit. vLLM forces
// it; zod checks it again, then the clause check keeps it only if the clause is real.
export const schema_agent_adel_explainer = z.object({
  clause_id: z.string().describe('A clause_id returned by policy_list_clauses'),
  severity: z.enum(enum_adel_severity),
  span_ids: z.array(z.string()).min(1),
  statement: z.literal(adel_statement),
  note: z.string().max(adel_note_max).describe('One line for the host, without the sensitive value'),
  certification: z.literal(false),
})

export type type_agent_adel_explainer = z.infer<typeof schema_agent_adel_explainer>

// The schema sent to vLLM for one call: clause_id can only be one of this hit's candidate
// clauses, so the model cannot write any other string (the clause check still runs after).
export function schema_agent_adel_explainer_for(clause_ids: readonly [string, ...string[]]) {
  return schema_agent_adel_explainer.extend({
    clause_id: z.enum(clause_ids).describe('One of the candidate clause_ids, copied exactly'),
  })
}

// The flag that is saved and sent to the host and moderators (guideline §6.2). Adel flags; he
// never certifies: certification is false on every flag (red line 4).
export const schema_adel_flag = z.object({
  flag_id: z.string().min(1),
  pack_id: z.string().min(1),
  pack_version: z.string().min(1),
  clause_id: z.string().min(1),
  severity: z.enum(enum_adel_severity),
  evidence: z.object({ span_ids: z.array(z.string()).min(1) }),
  statement: z.literal(adel_statement),
  note: z.string().max(adel_note_max),
  certification: z.literal(false),
})

export type type_adel_flag = z.infer<typeof schema_adel_flag>
