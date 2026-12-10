import { randomUUID } from 'node:crypto'
import {
  adel_note_max,
  adel_statement,
  enum_adel_severity,
  schema_agent_adel_explainer,
  type type_adel_clause,
  type type_adel_detector,
  type type_adel_flag,
  type type_adel_pack,
} from '@agents/constant/types'
import type { adel_hit } from '@agents/adel/detect/detect.ai'

// From detector hits to flags (guideline §6.2, flow steps 2 to 5).
//   adel_flag_drafts   one draft per detector and span, with the pack's candidate clauses.
//   adel_flag_check    the clause check on the Explainer's answer: a clause_id that is not in the
//                      loaded pack version, or not a candidate for this hit, drops the flag.
//   adel_flag_by_rules the same flag without the model, so Adel keeps flagging when Qwen3 is
//                      busy or down.
// Whatever the path, the flag is built here: certification is always false, the statement is
// fixed, the severity is the clause's, and the note never repeats the sensitive value.

export type adel_flag_draft = {
  span_id: string
  detector_id: type_adel_detector
  previews: string[]
  clauses: type_adel_clause[]
}

export type adel_flag_result =
  | { kept: true; flag: type_adel_flag }
  | { kept: false; reason: 'schema' | 'clause_unknown' | 'clause_not_candidate' | 'span_unknown' }

const adel_detector_note: Record<type_adel_detector, string> = {
  card: 'A payment card number was said.',
  iban: 'A bank account number (IBAN) was said.',
  email: 'An email address was said.',
  phone: 'A phone number was said.',
  ma_cin: 'A national ID card number was said.',
  health_terms_fr: 'Health information was mentioned.',
  health_terms_en: 'Health information was mentioned.',
  health_terms_ar: 'Health information was mentioned.',
  payment_terms_fr: 'Payment details were mentioned.',
  payment_terms_en: 'Payment details were mentioned.',
  payment_terms_ar: 'Payment details were mentioned.',
}

function adel_severity_rank(severity: type_adel_clause['severity']) {
  return enum_adel_severity.indexOf(severity)
}

// One host-facing line per detector hit: hits of the same detector in the same span are one
// draft. A detector no clause of this pack names gives no draft: the pack does not care.
export function adel_flag_drafts(hits: adel_hit[], pack: type_adel_pack): adel_flag_draft[] {
  const drafts = new Map<string, adel_flag_draft>()
  for (const hit of hits) {
    const key = `${hit.span_id}\n${hit.detector_id}`
    const draft = drafts.get(key)
    if (draft) {
      draft.previews.push(hit.preview)
      continue
    }
    const clauses = pack.clauses.filter((clause) => clause.detectors.includes(hit.detector_id))
    if (clauses.length) drafts.set(key, { span_id: hit.span_id, detector_id: hit.detector_id, previews: [hit.preview], clauses })
  }
  return [...drafts.values()]
}

export function adel_note_default(draft: adel_flag_draft, clause: type_adel_clause) {
  return `${adel_detector_note[draft.detector_id]} ${clause.title}.`.slice(0, adel_note_max)
}

// A note that could carry the value is replaced: four digits in a row, or an email address.
function adel_note_safe(note: string, draft: adel_flag_draft, clause: type_adel_clause) {
  const text = note.trim()
  if (!text || /\d[\d .-]{2,}\d/.test(text) || /\S@\S/.test(text)) return adel_note_default(draft, clause)
  return text
}

function adel_flag(pack: type_adel_pack, clause: type_adel_clause, span_ids: string[], note: string): type_adel_flag {
  return {
    flag_id: randomUUID(),
    pack_id: pack.pack_id,
    pack_version: pack.pack_version,
    clause_id: clause.clause_id,
    // The pack decides how serious a clause is, not the model.
    severity: clause.severity,
    evidence: { span_ids },
    statement: adel_statement,
    note,
    certification: false,
  }
}

export function adel_flag_check(
  output: unknown,
  draft: adel_flag_draft,
  pack: type_adel_pack,
  meeting_span_ids: ReadonlySet<string>,
): adel_flag_result {
  const parsed = schema_agent_adel_explainer.safeParse(output)
  if (!parsed.success) return { kept: false, reason: 'schema' }
  const clause = pack.clauses.find((entry) => entry.clause_id === parsed.data.clause_id)
  if (!clause) return { kept: false, reason: 'clause_unknown' }
  if (!draft.clauses.some((entry) => entry.clause_id === clause.clause_id)) return { kept: false, reason: 'clause_not_candidate' }
  // Only phrases of this meeting are evidence, and the phrase the detector hit always is.
  const span_ids = [...new Set([draft.span_id, ...parsed.data.span_ids])].filter((id) => meeting_span_ids.has(id))
  if (!span_ids.includes(draft.span_id)) return { kept: false, reason: 'span_unknown' }
  return { kept: true, flag: adel_flag(pack, clause, span_ids, adel_note_safe(parsed.data.note, draft, clause)) }
}

// Without the model: the most serious candidate clause and the default note.
export function adel_flag_by_rules(draft: adel_flag_draft, pack: type_adel_pack): type_adel_flag {
  const clause = [...draft.clauses].sort((a, b) => adel_severity_rank(b.severity) - adel_severity_rank(a.severity))[0]!
  return adel_flag(pack, clause, [draft.span_id], adel_note_default(draft, clause))
}
