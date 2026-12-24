import type { type_anis_answer, type_anis_reason_code } from '@contracts/room'
import type { type_agent_anis_voice } from '@agents/constant/types'

export type citation_answer = Omit<type_anis_answer, 'question_id'>

// The Citation Check (guideline §5.3 layer 5, red line 7). Runs on every model answer before
// it is saved or sent: a span_id must be a phrase of this meeting, a goal_id a point of its
// brief. Unbacked claims are dropped, and moved to not_sure with the reason, never kept.
const citation_failed: type_anis_reason_code = 'citation'
export type citation_scope = { span_ids: Set<string>; goals: Map<string, string> }

// A model that writes the placeholder instead of leaving the answer empty.
const citation_placeholder = /^\s*(not?[_ ]?sure|n\/a|none)\.?\s*$/i

const citation_escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// What is left of a sentence that only gave the source: "This information is [cited in SG_1]."
const citation_leftover =
  /^(?:(?:this|that|it|the)(?:\s+(?:information|statement|answer|detail|fact|figure))?(?:\s+(?:is|was|comes?|came|has been))?(?:\s+(?:stated|cited|mentioned|said|found|based|supported|backed|confirmed|noted|given|referenced))?|(?:ceci|cela|cette (?:information|réponse)|c['\u2019]est)(?:\s+(?:est|a été|vient|provient))?(?:\s+(?:indiquée?|citée?|mentionnée?|dite?|basée?|confirmée?))?)\s*[.!?]?$/i

// A pointer to the sources with no id at all: "…, comme indiqué dans la phrase." (seen with Qwen3
// once it answered in French). The citations are in span_ids, so the words go.
const citation_pointer = new RegExp(
  [
    String.raw`,?\s+(?:as|like)\s+(?:stated|mentioned|noted|said|discussed|recorded|shown)\s+in\s+the\s+(?:phrases?|transcript|meeting\s+data|conversation)[^.!?]*`,
    String.raw`,?\s+(?:comme|tel(?:le)?s?\s+que)\s+(?:indiqué|mentionné|dit|noté)e?s?\s+dans\s+(?:la|les|le)\s+(?:phrases?|transcription|conversation|données)[^.!?]*`,
    String.raw`,?\s+(?:with|in|from|per)\s+the\s+(?:phrases?|transcript)(?=\s*[.!?])`,
    String.raw`,?\s+(?:avec|dans|selon|d['’]après)\s+(?:la|les)\s+phrases?(?=\s*[.!?])`,
    String.raw`\s*(?:This|It)\s+(?:was|is|has\s+been)\s+(?:confirmed|stated|mentioned|said|noted|recorded)\s+in\s+the\s+(?:phrases?|transcript|conversation|meeting\s+data)[^.!?]*[.!?]?`,
    String.raw`[،,]?\s*(?:حسب|بحسب|كما\s+(?:ورد|جاء|ذكر)\s+في)\s+(?:المحادثة|الجملة|الجمل|النص)[^.!?؟]*`,
  ].join('|'),
  'gi',
)

// The answer text is read by people: ids belong in the fields, not in the sentences. Qwen3
// writes them anyway ("(goal_id: p1)", "with span_id SG_1"), so they are taken out here.
export function citation_clean_text(text: string, ids: Iterable<string>) {
  const pointed = text.replace(citation_pointer, '').replace(/\s+([.!?؟])/g, '$1')
  if (pointed !== text) text = pointed
  const known = [...ids].filter(Boolean).sort((a, b) => b.length - a.length).map(citation_escape)
  // Whole ids only, never part of a word.
  const id = `(?<![\\w-])(?:${[...known, '[A-Z]{2}_[0-9a-f]{6,}'].join('|')})(?![\\w-])`
  const label = '(?:span|goal)[_ ]?ids?'
  // Quotes around an id, French guillemets included: « p1 ».
  const one = `(?:['"\u2018\u2019\u201c\u201d\u00ab\u2039]\\s*)?${id}(?:\\s*['"\u2018\u2019\u201c\u201d\u00bb\u203a])?`
  // "SG_1, SG_2, and SG_3", "SG_1 and SG_2", "SG_1, et SG_2", "SG_1 و SG_2".
  const list = `${one}(?:\\s*(?:,\\s*(?:and|et|و)?|and|et|و)\\s*${one})*`
  const cleaned = text
    // "(goal_id: p1)", "(span_id SG_1, SG_2)"
    .replace(new RegExp(`\\s*\\(\\s*(?:${label}\\s*[:=]?\\s*)?${list}\\s*\\)`, 'gi'), '')
    // "with the span_id SG_1", "avec le goal_id 'p1'", "cited by span_id: SG_1"
    .replace(new RegExp(`,?\\s*(?:(?:as\\s+cited\\s+(?:by|in)|cited\\s+(?:by|in)|cited|with|from|by|avec|par)\\s+)?(?:(?:the|le|la|l')\\s*)?(?:evidence\\s+from\\s+)?${label}\\s*[:=]?\\s*${list}`, 'gi'), '')
    // A bare id left in the text.
    .replace(new RegExp(`\\s*${one}`, 'g'), '')
    .replace(/\s+([.,;:!?])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim()
  if (cleaned === text.trim()) return cleaned
  // An id taken out can leave its preposition behind: "This was covered in." (seen with Qwen3).
  // A list cut short leaves its joining word: "This was confirmed, and." (seen with Qwen3). A
  // pointer to the source left without its source goes too: "…1.9 million, as stated."
  const repair = (value: string) =>
    value
      .replace(/(?:\s*[,;،]\s*(?:(?:and|et|or|ou|و)\s*)?|\s+(?:and|et|or|ou|و)\s*)(?=[.!?؟)]|$)/gi, '')
      .replace(/\s+(?:in|under|from|by|with|at|see|on|of|dans|sous|par|avec|selon|de|du|des|في|من|فـ|ف|ب|ل)(?=\s*(?:[.,;:!?)؟،]|$))/gi, '')
      .replace(/,?\s+(?:as|like)\s+(?:stated|mentioned|noted|said|cited|discussed|recorded|shown)(?=\s*(?:[.,;:!?)]|$))/gi, '')
      .replace(/,?\s+(?:comme|tel que)\s+(?:indiqué|mentionné|dit|cité|noté)e?s?(?=\s*(?:[.,;:!?)]|$))/gi, '')
      .replace(/\s+([.,;:!?؟،])/g, '$1')
      .replace(/[,;،]+(?=[.!?؟])/g, '')
      // A sentence that began with an id: "…the amount. goal_id g1, 'Budget' is covered."
      .replace(/([.!?؟])\s*[,;،]\s*/g, '$1 ')
      .trim()
  // Each step can uncover another ("dans et." → "dans." → "."), so until nothing changes.
  let repaired = cleaned
  for (let pass = 0; pass < 4; pass++) {
    const next = repair(repaired)
    if (next === repaired) break
    repaired = next
  }
  // Only sentences the cleaning cut short: one the model wrote that way stays.
  return repaired
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => text.includes(sentence) || !citation_leftover.test(sentence))
    .join(' ')
}

export function ai_citation_check(output: type_agent_anis_voice, scope: citation_scope) {
  const not_sure = [...output.not_sure]
  let dropped = 0
  // Ids that do not exist in this meeting at all: the model made them up.
  let invented = 0
  const real_spans = (ids: string[]) => {
    const kept = [...new Set(ids)].filter((id) => scope.span_ids.has(id))
    dropped += new Set(ids).size - kept.length
    invented += new Set(ids).size - kept.length
    return kept
  }

  const covered: citation_answer['covered'] = []
  for (const entry of output.covered) {
    const title = scope.goals.get(entry.goal_id)
    const span_ids = real_spans(entry.span_ids)
    if (title !== undefined && span_ids.length) {
      covered.push({ goal_id: entry.goal_id, span_ids })
      continue
    }
    dropped++
    if (title === undefined) invented++
    not_sure.push({ point: title ?? 'the answer', reason: citation_failed })
  }

  const covered_ids = new Set(covered.map((entry) => entry.goal_id))
  const uncovered: citation_answer['uncovered'] = []
  for (const entry of output.uncovered) {
    const title = scope.goals.get(entry.goal_id)
    // A point cannot be both: the cited spans win.
    if (title === undefined || covered_ids.has(entry.goal_id)) {
      dropped++
      if (title === undefined) invented++
      continue
    }
    // The title comes from the brief, not from the model.
    uncovered.push({ goal_id: entry.goal_id, title, evidence: 'no covering span' })
  }

  const span_ids = real_spans(output.span_ids)
  let text = citation_clean_text(output.answer.trim(), [...scope.span_ids, ...scope.goals.keys()])
  if (citation_placeholder.test(text)) text = ''
  // The text cannot be checked word by word. When the answer cites phrases or points this
  // meeting does not have, and nothing real is left to back it, its text was written from
  // something else: it is not shown.
  if (invented && text && !span_ids.length && !covered.length) {
    text = ''
    not_sure.unshift({ point: 'the answer', reason: citation_failed })
  }

  return {
    answer: {
      answer: text,
      span_ids,
      covered,
      uncovered,
      not_sure: not_sure.slice(0, 8),
    } satisfies citation_answer,
    dropped,
  }
}

// When the model cannot answer (timeout, error, invalid shape): not_sure with the reason.
export function ai_answer_not_sure(reason: string): citation_answer {
  return {
    answer: '',
    span_ids: [],
    covered: [],
    uncovered: [],
    not_sure: [{ point: 'the question', reason }],
  }
}
