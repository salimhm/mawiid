import { randomUUID } from 'node:crypto'
import {
  adel_note_max,
  adel_statement,
  enum_adel_detector,
  enum_adel_severity,
  schema_agent_adel_explainer,
  type type_adel_detector,
  type type_adel_flag,
  type type_adel_pack,
} from '@agents/constant/types'
import type { adel_hit } from '@agents/adel/detect/detect.ai'
import { adel_pack_clauses, type adel_clause_ref } from '@agents/adel/pack/pack.ai'

// From detector hits to flags (guideline §6.2, flow steps 2 to 5).
//   adel_flag_drafts   one draft per span, pack and clause, with that pack's candidate clauses:
//                      "this pack flags this clause" is one pack per flag, so GDPR does not hide
//                      NIS2's or DORA's duty on the same phrase, and two detectors pointing at the
//                      same clause give one flag.
//   adel_flag_check    the clause check on the Explainer's answer: a clause_id that is not in a
//                      loaded pack version, or not a candidate for this hit, drops the flag.
//   adel_flag_by_rules the same flag without the model, so Adel keeps flagging when Qwen3 is
//                      busy or down.
// Whatever the path, the flag is built here: certification is always false, the statement is
// fixed, the severity is the clause's, and the note never repeats the sensitive value.

export type adel_flag_draft = {
  span_id: string
  // The draft's name (and the adel_flag row's detector_id): the most specific detector that hit.
  detector_id: type_adel_detector
  // Every detector merged into this draft.
  detector_ids: type_adel_detector[]
  pack_id: string
  previews: string[]
  clauses: adel_clause_ref[]
}

export type adel_drop_reason = 'schema' | 'clause_unknown' | 'clause_not_candidate' | 'span_unknown'

export type adel_flag_result = { kept: true; flag: type_adel_flag } | { kept: false; reason: adel_drop_reason }

const adel_detector_note: Record<type_adel_detector, string> = {
  card: 'A payment card number was said.',
  iban: 'A bank account number (IBAN) was said.',
  email: 'An email address was said.',
  phone: 'A phone number was said.',
  ma_cin: 'A national ID card number was said.',
  secret: 'A password or secret key was said.',
  health_terms_fr: 'Health information was mentioned.',
  health_terms_en: 'Health information was mentioned.',
  health_terms_ar: 'Health information was mentioned.',
  payment_terms_fr: 'Payment details were mentioned.',
  payment_terms_en: 'Payment details were mentioned.',
  payment_terms_ar: 'Payment details were mentioned.',
  security_incident_fr: 'A security incident was mentioned.',
  security_incident_en: 'A security incident was mentioned.',
  security_incident_ar: 'A security incident was mentioned.',
  ict_disruption_fr: 'An IT outage or disruption was mentioned.',
  ict_disruption_en: 'An IT outage or disruption was mentioned.',
  ict_disruption_ar: 'An IT outage or disruption was mentioned.',
}

function adel_severity_rank(severity: adel_clause_ref['severity']) {
  return enum_adel_severity.indexOf(severity)
}

export function adel_draft_key(draft: Pick<adel_flag_draft, 'span_id' | 'detector_id' | 'pack_id'>) {
  return `${draft.span_id}\n${draft.detector_id}\n${draft.pack_id}`
}

// Which detector names a merged draft: a value (it carries the evidence) before a word list.
const adel_detector_priority: readonly type_adel_detector[] = ['secret', 'card', 'iban', 'ma_cin', 'email', 'phone']

function adel_detector_rank(detector: type_adel_detector) {
  const at = adel_detector_priority.indexOf(detector)
  return at >= 0 ? at : adel_detector_priority.length + enum_adel_detector.indexOf(detector)
}

// One host-facing line per phrase, pack and clause: "this pack flags this clause" once.
// Each hit gets the candidate clauses of each pack that names its detector. In one phrase and
// pack, hits whose candidate clauses overlap are one draft: a card number said with the words
// "card number", or "cancer" matched by the French and English lists, both point at the same
// clause, and the host gets one flag, not two. The draft is named after its most specific
// detector (a value before a word list), so a retried batch gives the same draft. A detector
// no loaded clause names gives no draft: the packs do not care about it.
export function adel_flag_drafts(hits: adel_hit[], packs: readonly type_adel_pack[]): adel_flag_draft[] {
  const groups = new Map<string, adel_flag_draft[]>()
  for (const hit of hits) {
    for (const clause of adel_pack_clauses(packs, [hit.detector_id])) {
      const group_key = `${hit.span_id}\n${clause.pack_id}`
      const group = groups.get(group_key) ?? []
      groups.set(group_key, group)
      let draft = group.find((entry) => entry.detector_ids.includes(hit.detector_id))
      if (!draft) {
        draft = { span_id: hit.span_id, detector_id: hit.detector_id, detector_ids: [hit.detector_id], pack_id: clause.pack_id, previews: [], clauses: [] }
        group.push(draft)
      }
      if (!draft.clauses.some((entry) => entry.clause_id === clause.clause_id)) draft.clauses.push(clause)
      if (!draft.previews.includes(hit.preview)) draft.previews.push(hit.preview)
    }
  }
  const drafts: adel_flag_draft[] = []
  for (const group of groups.values()) {
    // Merge the drafts of a phrase and pack that share a candidate clause, until none do.
    const merged: adel_flag_draft[] = []
    for (const draft of group) {
      let into = draft
      for (let index = merged.length - 1; index >= 0; index--) {
        const other = merged[index]!
        if (!other.clauses.some((clause) => into.clauses.some((entry) => entry.clause_id === clause.clause_id))) continue
        merged.splice(index, 1)
        into = {
          ...other,
          detector_ids: [...new Set([...other.detector_ids, ...into.detector_ids])],
          previews: [...new Set([...other.previews, ...into.previews])],
          clauses: [...other.clauses, ...into.clauses.filter((clause) => !other.clauses.some((entry) => entry.clause_id === clause.clause_id))],
        }
      }
      merged.push(into)
    }
    for (const draft of merged) {
      draft.detector_ids.sort((a, b) => adel_detector_rank(a) - adel_detector_rank(b))
      draft.detector_id = draft.detector_ids[0]!
      // Pack order, so the rules pick the same clause whatever the order of the hits.
      const order = new Map(adel_pack_clauses(packs, draft.detector_ids).map((clause, index) => [clause.clause_id, index]))
      draft.clauses.sort((a, b) => (order.get(a.clause_id) ?? 0) - (order.get(b.clause_id) ?? 0))
      drafts.push(draft)
    }
  }
  return drafts
}

export function adel_note_default(draft: Pick<adel_flag_draft, 'detector_id'>, clause: adel_clause_ref) {
  return `${adel_detector_note[draft.detector_id]} ${clause.title}.`.slice(0, adel_note_max)
}

// Words that turn a flag into a verdict (red line 4: Adel flags, he never certifies or gives a
// legal opinion), in English, French and Arabic. The note is asked in English; the others are
// there in case the model answers in the phrase's language.
const adel_verdict_words = new RegExp(
  `(?<![\\p{L}])(?:${[
    'compliant', 'non-compliant', 'noncompliant', 'complies', 'illegal\\p{L}*', 'unlawful\\p{L}*', 'lawful\\p{L}*', 'legal\\p{L}*',
    'violat\\p{L}*', 'infring\\p{L}*', 'against the law', 'breaks? the law', 'breach(?:es|ed)? of (?:the )?(?:law|gdpr|regulation)',
    'certif\\p{L}*', 'guilty', 'liable', 'liability', 'fined', 'penalt\\p{L}*',
    'conforme', 'non[ -]conforme', 'ill[ée]gal\\p{L}*', 'l[ée]gal\\p{L}*', 'illicite', 'licite', 'viol[ée]', 'enfrein\\p{L}*',
    'infraction', 'coupable', 'amende', 'sanction\\p{L}*',
    // Arabic words take و, ف, ب, ل or ك and the article ال in front of them: القانوني, والمخالفة.
    '[وفبلك]?(?:ال)?(?:مطابق|قانوني|مخالف|انتهاك|شرعي|غرام)\\p{L}*',
  ].join('|')})(?![\\p{L}])`,
  'iu',
)

function adel_names_in(text: string, names: readonly string[]) {
  const words = names.filter((name) => name.length >= 3).map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return words.length > 0 && new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.join('|')})(?![\\p{L}\\p{N}])`, 'iu').test(text)
}

// The note is the only free text the host reads, so code decides whether the model's note is
// used. It is replaced by the default note when it could carry:
//   - the value: four digits in a row, an email address, a word mixing letters and digits;
//   - a verdict: compliant, illegal, violation... (red line 4);
//   - a person: a participant's name (guideline §6.2: never name or judge the person).
// Health clauses always get the default note: a free sentence about health next to a meeting's
// phrase writes health data about someone into a new record.
function adel_note_safe(note: string, draft: adel_flag_draft, clause: adel_clause_ref, names: readonly string[]) {
  const text = note.trim()
  if (
    !text ||
    draft.detector_ids.some((detector) => detector.startsWith('health')) ||
    /\d[\d .-]{2,}\d/.test(text) ||
    /\S@\S/.test(text) ||
    /\b(?=\w*\d)(?=\w*[A-Za-z])\w{6,}\b/.test(text) ||
    adel_verdict_words.test(text) ||
    adel_names_in(text, names)
  )
    return adel_note_default(draft, clause)
  return text
}

function adel_flag(clause: adel_clause_ref, span_ids: string[], note: string): type_adel_flag {
  return {
    flag_id: randomUUID(),
    pack_id: clause.pack_id,
    pack_version: clause.pack_version,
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
  packs: readonly type_adel_pack[],
  meeting_span_ids: ReadonlySet<string>,
  // The participants' first and last names: a note that names one is replaced.
  names: readonly string[] = [],
): adel_flag_result {
  const parsed = schema_agent_adel_explainer.safeParse(output)
  if (!parsed.success) return { kept: false, reason: 'schema' }
  const known = packs.some((pack) => pack.clauses.some((clause) => clause.clause_id === parsed.data.clause_id))
  if (!known) return { kept: false, reason: 'clause_unknown' }
  const clause = draft.clauses.find((entry) => entry.clause_id === parsed.data.clause_id)
  if (!clause) return { kept: false, reason: 'clause_not_candidate' }
  // Only phrases of this meeting are evidence, and the phrase the detector hit always is.
  const span_ids = [...new Set([draft.span_id, ...parsed.data.span_ids])].filter((id) => meeting_span_ids.has(id))
  if (!span_ids.includes(draft.span_id)) return { kept: false, reason: 'span_unknown' }
  return { kept: true, flag: adel_flag(clause, span_ids, adel_note_safe(parsed.data.note, draft, clause, names)) }
}

// Without the model: the pack's most serious candidate clause (the first one in pack order on
// a tie) and the default note.
export function adel_flag_by_rules(draft: adel_flag_draft): type_adel_flag {
  const clause = draft.clauses.reduce((best, clause) => (adel_severity_rank(clause.severity) > adel_severity_rank(best.severity) ? clause : best))
  return adel_flag(clause, [draft.span_id], adel_note_default(draft, clause))
}
