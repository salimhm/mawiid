import type { type_anis_answer } from '@contracts/room'
import type { type_agent_anis_voice } from '@agent/anis-voice.schema.agent'

type citation_answer = Omit<type_anis_answer, 'question_id'>

// The Citation Check (guideline §5.3 layer 5, red line 7). Runs on every model answer before
// it is saved or sent: a span_id must be a phrase of this meeting, a goal_id a point of its
// brief. Unbacked claims are dropped, and moved to not_sure with the reason, never kept.
export type citation_scope = { span_ids: Set<string>; goals: Map<string, string> }

export function ai_citation_check(output: type_agent_anis_voice, scope: citation_scope) {
  const not_sure = [...output.not_sure]
  let dropped = 0
  const real_spans = (ids: string[]) => {
    const kept = [...new Set(ids)].filter((id) => scope.span_ids.has(id))
    dropped += new Set(ids).size - kept.length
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
    not_sure.push({
      point: title ?? entry.goal_id,
      reason: title === undefined ? 'not a point of this meeting' : 'no phrase of this meeting backs it',
    })
  }

  const covered_ids = new Set(covered.map((entry) => entry.goal_id))
  const uncovered: citation_answer['uncovered'] = []
  for (const entry of output.uncovered) {
    const title = scope.goals.get(entry.goal_id)
    // A point cannot be both: the cited spans win.
    if (title === undefined || covered_ids.has(entry.goal_id)) {
      dropped++
      continue
    }
    // The title comes from the brief, not from the model.
    uncovered.push({ goal_id: entry.goal_id, title, evidence: 'no covering span' })
  }

  return {
    answer: {
      answer: output.answer.trim(),
      span_ids: real_spans(output.span_ids),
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
