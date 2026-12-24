import { z } from 'zod';
import type { type_azimuth_refusal } from '@contracts/room';

export const enum_ai_agent = ['anis', 'adel', 'azimuth'] as const;
export const enum_ai_question_agent = ['anis', 'adel', 'azimuth'] as const;
export const enum_ai_route_reason = ['name', 'meeting_scope', 'catalog', 'compliance', 'default'] as const;

export type type_ai_agent = (typeof enum_ai_agent)[number];
export type type_ai_question_agent = (typeof enum_ai_question_agent)[number];
export type type_ai_route_reason = (typeof enum_ai_route_reason)[number];

const ai_router_word = (source: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${source})(?![\\p{L}\\p{N}])`, 'iu');

export const ai_router_name = [
  { agent: 'anis', pattern: /\banis\b|انيس/i },
  { agent: 'azimuth', pattern: /\bazimuth?\b|ازيموت|ازيموث/i },
  { agent: 'adel', pattern: /\badel\b|عادل/i },
] as const;

export const ai_router_meeting_scope = [
  /\b(agenda|goals?|briefing|objectifs?|ordre du jour|did we (cover|forget|miss)|have we covered|avons-nous (couvert|oublié))\b/i,
  /جدول الأعمال|جدول الاعمال|الأهداف|الاهداف|الأجندة|الاجندة|واش نسينا|هل غطينا/,
];

export const ai_router_data_intent = [
  ai_router_word('how much|how many|totals?|sum|amount|number of|count|average|combien|montant|nombre de|somme|moyenne|chiffres?'),
  ai_router_word('[qt][1-4]|(?:19|20)\\d{2}'),
  ai_router_word('شحال|قداش|كم|(?:و|ب|ف|ل)?(?:ال)?(?:مجموع|اجمالي|عدد|ربع)'),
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
  user_id?: number | null;
  text: string;
  request_uid?: string | null;
};

export type type_ai_agent_context = Map<string | symbol, unknown>;

export const enum_azimuth_refusal = ['no_view', 'no_grant', 'cap', 'pack_block', 'not_sure', 'gate_unconfigured'] as const satisfies readonly type_azimuth_refusal[];
export const enum_azimuth_status = ['answered', 'failed'] as const;

export const schema_azimuth_answer = z.object({
  question_id: z.string().optional(),
  answer: z.string(),
  view_id: z.string().nullable(),
  grant_id: z.string().nullable(),
  query_id: z.string().nullable(),
  row_count: z.number().int().min(0),
  masked_columns: z.array(z.string()),
  span: z.literal('none'),
  refusal: z.enum(enum_azimuth_refusal).nullable(),
});

export const schema_azimuth_reply = schema_azimuth_answer.extend({
  view_title: z.string().nullable(),
  status: z.enum(enum_azimuth_status),
  outcome: z.string(),
});

export type type_azimuth_answer = z.infer<typeof schema_azimuth_answer>;
export type type_azimuth_reply = z.infer<typeof schema_azimuth_reply>;

export type type_ai_agent_reply = { text: string; model?: string; azimuth?: type_azimuth_reply | null };

export type type_ai_agent_run = (input: type_ai_agent_input, context?: type_ai_agent_context) => Promise<type_ai_agent_reply>;

export const schema_ai_workflow_input = z.object({
  tenant_id: z.string().trim().min(1),
  meeting_id: z.string().trim().min(1),
  user_id: z.number().int().positive().nullable().default(null),
  text: z.string().trim().min(1).max(2000),
  addressed: z.enum(enum_ai_question_agent).nullable().default(null),
  request_uid: z.string().trim().min(1).nullable().default(null),
});

export const schema_ai_workflow_result = z.object({
  agent: z.enum(enum_ai_question_agent),
  reason: z.enum(enum_ai_route_reason),
  text: z.string(),
  model: z.string(),
  latency_ms: z.number(),
  azimuth: schema_azimuth_reply.nullable(),
});

export type type_ai_workflow_input = z.input<typeof schema_ai_workflow_input>;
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

// The language to answer a live question in: the question's own. Read in code, because Qwen3
// told only "answer in the language of the question" still answered French and Darija in English
// (live check, 24 Dec). Arabic letters (Darija or Standard Arabic): "Modern Standard Arabic", for
// the answers the code writes; see anis_answer_language for the model's. Darija in Latin letters
// gets French, the other written language of Moroccan meetings. Unclear (a name, a number, a
// mix): the install's language.
const darija_latin = /\b(?:wach|wash|chno|chnou|ch7al|chhal|dyal|dyali|kayn|kayna|bghit|bghina|khas|khasna|daba|3lach|fin|kifach|chkoun|ba9i|baqi|mazal|safi|ghadi|hdarna|hadrna|nsina|wa9t|lwe9t)\b/i
const french_words = /\b(?:est|sont|que|qu|quel|quelle|quels|quelles|qui|quoi|combien|comment|pourquoi|les|des|une|pour|avec|dans|sur|nous|vous|on|reste|réunion|ordre|a-t-on|avons|faut|il|elle|du|au|aux|ce|cette|c'est)\b/i
const english_words = /\b(?:what|who|whom|how|why|when|where|which|did|do|does|we|the|is|are|was|were|have|has|left|anything|meeting|agenda|about|our|of)\b/i

export function anis_question_language(question: string, fallback = anis_language()) {
  const text = question.normalize('NFC')
  const arabic = (text.match(/[\u0600-\u06ff]/g) ?? []).length
  const latin = (text.match(/[A-Za-zÀ-ÿ]/g) ?? []).length
  if (arabic >= 2 && arabic >= latin) return 'Modern Standard Arabic'
  if (darija_latin.test(text) || /\b[a-z]*[379][a-z]+\b/i.test(text)) return 'French'
  const french = (text.match(new RegExp(french_words, 'gi')) ?? []).length + (/[éèêàùçôîœ]|['’](?:on|il|elle|est)\b/i.test(text) ? 2 : 0)
  const english = (text.match(new RegExp(english_words, 'gi')) ?? []).length
  if (french > english) return 'French'
  if (english > french) return 'English'
  return fallback
}

// The language Qwen3 writes a live answer in. Arabic is not trusted yet: in the 24 Dec live checks
// its Arabic and Darija answers got facts wrong ("1,9 million" garbled, a stray English word,
// "20 minutes left" written as "not 20 minutes"), in Darija and in Standard Arabic alike. Until a
// model writes Arabic reliably, those questions get the install's language, which had the facts
// right in every run. The fixed Arabic phrases the code writes (what is left, who is here) stay.
export function anis_answer_language(question: string, fallback = anis_language()) {
  const language = anis_question_language(question, fallback)
  return /arabic/i.test(language) ? fallback : language
}

// Cue words proposed for one agenda point.
export const schema_agent_anis_cues = z.object({ cues: z.array(z.string().max(80)).min(1).max(16) })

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

export const enum_azimuth_column_type = ['text', 'number', 'money', 'date', 'quarter'] as const
export const enum_azimuth_filter_op = ['eq', 'in', 'gte', 'lte'] as const
export const enum_azimuth_language = ['en', 'fr', 'ar'] as const
export const enum_azimuth_planner_refusal = ['no_view', 'not_sure'] as const
export const enum_azimuth_view_status = ['draft', 'approved'] as const
export const enum_azimuth_grant_subject = ['department', 'user'] as const

export type type_azimuth_column_type = (typeof enum_azimuth_column_type)[number]
export type type_azimuth_filter_op = (typeof enum_azimuth_filter_op)[number]
export type type_azimuth_language = (typeof enum_azimuth_language)[number]

export const azimuth_row_cap = 50
export const azimuth_gate_timeout_ms = 3_000
export const azimuth_filter_values_max = 20
export const azimuth_speaker_rows_max = 50
export const azimuth_speaker_text_max = 400
export const azimuth_answer_max = 1200

const azimuth_ops_all = enum_azimuth_filter_op
export const azimuth_filter_ops: Record<type_azimuth_column_type, readonly [type_azimuth_filter_op, ...type_azimuth_filter_op[]]> = {
  text: ['eq', 'in'],
  number: azimuth_ops_all,
  money: azimuth_ops_all,
  date: azimuth_ops_all,
  quarter: azimuth_ops_all,
}

const azimuth_identifier = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,62}$/)

export const schema_azimuth_column = z.object({
  name: z.string().regex(/^[a-z][a-z0-9_]{0,62}$/),
  source: azimuth_identifier.optional(),
  type: z.enum(enum_azimuth_column_type),
  unit: z.string().min(1).max(12).nullable().default(null),
  description: z.string().max(200).default(''),
  masked: z.boolean().default(false),
  filterable: z.boolean().default(false),
  values: z.array(z.string().min(1).max(80)).min(1).max(200).nullable().default(null),
  tags: z.array(z.string().min(1).max(40)).max(10).default([]),
})

export const schema_azimuth_view_title = z.object({
  en: z.string().min(1).max(120),
  fr: z.string().min(1).max(120).optional(),
  ar: z.string().min(1).max(120).optional(),
})

export const schema_azimuth_view_source = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,62}(?:\.[A-Za-z_][A-Za-z0-9_]{0,62})?$/)

export const schema_azimuth_view_terms = z.array(z.string().trim().min(2).max(60)).max(40)

export type type_azimuth_column = z.output<typeof schema_azimuth_column> & { source: string }
export type type_azimuth_view_title = z.output<typeof schema_azimuth_view_title>

export const schema_azimuth_filter = z.object({
  column: z.string().min(1).max(63),
  op: z.enum(enum_azimuth_filter_op),
  value: z
    .union([z.string().min(1).max(80), z.array(z.string().min(1).max(80)).min(1).max(azimuth_filter_values_max)])
    .transform((value) => (Array.isArray(value) ? value : [value])),
})

export const schema_azimuth_plan = z.object({
  view_id: z.string().min(1).max(80),
  columns: z.array(z.string().min(1).max(63)).min(1).max(12),
  filters: z.array(schema_azimuth_filter).max(6).default([]),
  order_by: z.object({ column: z.string().min(1).max(63), direction: z.enum(['asc', 'desc']) }).nullable().default(null),
  limit: z.number().int().min(1),
  purpose: z.string().trim().min(3).max(200),
})

export type type_azimuth_plan = z.output<typeof schema_azimuth_plan>
export type type_azimuth_plan_input = z.input<typeof schema_azimuth_plan>

export type type_azimuth_planner_view = {
  view_id: string
  columns: readonly { name: string; type: type_azimuth_column_type; masked: boolean; filterable: boolean; values: readonly string[] | null }[]
}

export type type_agent_azimuth_planner = {
  view_id: string | null
  columns: string[]
  filters: { column: string; op: type_azimuth_filter_op; value: string[] }[]
  order_by: { column: string; direction: 'asc' | 'desc' } | null
  limit: number
  purpose: string
  refusal: (typeof enum_azimuth_planner_refusal)[number] | null
  reason: string | null
}

function azimuth_unique<T>(items: readonly T[]) {
  return [...new Set(items)]
}

function azimuth_enum(values: readonly string[]) {
  return z.enum(azimuth_unique(values) as [string, ...string[]])
}

export function schema_agent_azimuth_planner_for(views: readonly type_azimuth_planner_view[]) {
  const columns = views.flatMap((view) => view.columns)
  const orderable = columns.filter((column) => !column.masked).map((column) => column.name)
  const filterable = [
    ...new Map(
      columns
        .filter((column) => column.filterable && !column.masked)
        .map((column) => [`${column.name}|${column.type}|${(column.values ?? []).join('|')}`, column] as const),
    ).values(),
  ]
  const filters = filterable.map((column) =>
    z.object({
      column: azimuth_enum([column.name]),
      op: z.enum(azimuth_filter_ops[column.type]),
      value: z
        .array(column.values?.length ? azimuth_enum(column.values) : z.string().min(1).max(80))
        .min(1)
        .max(azimuth_filter_values_max),
    }),
  )
  const filter = filters.length > 1 ? z.union(filters as unknown as [z.ZodTypeAny, z.ZodTypeAny, ...z.ZodTypeAny[]]) : filters[0]
  return z.object({
    view_id: azimuth_enum(views.map((view) => view.view_id))
      .nullable()
      .describe('The view_id of the one view that answers, copied exactly, or null when you refuse'),
    columns: z.array(azimuth_enum(columns.map((column) => column.name))).max(12),
    filters: filter ? z.array(filter).max(6) : z.array(z.string()).max(0),
    order_by: orderable.length
      ? z.object({ column: azimuth_enum(orderable), direction: z.enum(['asc', 'desc']) }).nullable()
      : z.null(),
    limit: z.number().int().min(1).max(azimuth_row_cap),
    purpose: z.string().max(200),
    refusal: z.enum(enum_azimuth_planner_refusal).nullable(),
    reason: z.string().max(200).nullable(),
  })
}

export const schema_agent_azimuth_speaker = z.object({
  text: z
    .string()
    .min(1)
    .max(azimuth_speaker_text_max)
    .describe('One or two short sentences, with {rN.column} where each value goes and no figure written out'),
})

export type type_agent_azimuth_speaker = z.infer<typeof schema_agent_azimuth_speaker>
