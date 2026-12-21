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

// The answer text is read by people: ids belong in the fields, not in the sentences. Qwen3
// writes them anyway ("(goal_id: p1)", "with span_id SG_1"), so they are taken out here.
export function citation_clean_text(text: string, ids: Iterable<string>) {
  const known = [...ids].filter(Boolean).sort((a, b) => b.length - a.length).map(citation_escape)
  // Whole ids only, never part of a word.
  const id = `(?<![\\w-])(?:${[...known, '[A-Z]{2}_[0-9a-f]{6,}'].join('|')})(?![\\w-])`
  const label = '(?:span|goal)[_ ]?ids?'
  // Quotes around an id, French guillemets included: « p1 ».
  const one = `(?:['"\u2018\u2019\u201c\u201d\u00ab\u2039]\\s*)?${id}(?:\\s*['"\u2018\u2019\u201c\u201d\u00bb\u203a])?`
  const list = `${one}(?:\\s*(?:,|and|et)\\s*${one})*`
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
  const repaired = cleaned
    .replace(/\s+(?:in|under|from|by|with|at|see|on|of|dans|sous|par|avec|selon|de|du|des)(?=\s*(?:[.,;:!?)]|$))/gi, '')
    .replace(/\s+([.,;:!?])/g, '$1')
    .trim()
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
