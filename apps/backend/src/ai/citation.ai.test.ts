import { describe, expect, test } from 'bun:test'
import { ai_answer_not_sure, ai_citation_check } from '@ai/citation.ai'

const scope = {
  span_ids: new Set(['SG_1', 'SG_2', 'SG_3']),
  goals: new Map([
    ['p1', 'Budget review'],
    ['p2', 'Roadmap dates'],
  ]),
}

describe('ai_citation_check', () => {
  test('keeps backed claims and takes titles from the brief', () => {
    const { answer, dropped } = ai_citation_check(
      {
        answer: ' The budget was discussed. ',
        span_ids: ['SG_1', 'SG_2'],
        covered: [{ goal_id: 'p1', span_ids: ['SG_1', 'SG_2'] }],
        uncovered: [{ goal_id: 'p2', title: 'whatever the model wrote', evidence: 'no covering span' }],
        not_sure: [],
      },
      scope,
    )
    expect(dropped).toBe(0)
    expect(answer).toEqual({
      answer: 'The budget was discussed.',
      span_ids: ['SG_1', 'SG_2'],
      covered: [{ goal_id: 'p1', span_ids: ['SG_1', 'SG_2'] }],
      uncovered: [{ goal_id: 'p2', title: 'Roadmap dates', evidence: 'no covering span' }],
      not_sure: [],
    })
  })

  test('drops invented span ids and goal ids, and says why in not_sure', () => {
    const { answer, dropped } = ai_citation_check(
      {
        answer: 'Hiring was agreed.',
        span_ids: ['SG_1', 'SG_999'],
        covered: [
          { goal_id: 'p1', span_ids: ['SG_404'] },
          { goal_id: 'p9', span_ids: ['SG_3'] },
        ],
        uncovered: [{ goal_id: 'p7', title: 'Hiring', evidence: 'no covering span' }],
        not_sure: [],
      },
      scope,
    )
    expect(answer.span_ids).toEqual(['SG_1'])
    expect(answer.covered).toEqual([])
    expect(answer.uncovered).toEqual([])
    expect(answer.not_sure).toEqual([
      { point: 'Budget review', reason: 'no phrase of this meeting backs it' },
      { point: 'p9', reason: 'not a point of this meeting' },
    ])
    expect(dropped).toBe(5)
  })

  test('a point cannot be covered and uncovered at once', () => {
    const { answer } = ai_citation_check(
      {
        answer: 'x',
        span_ids: [],
        covered: [{ goal_id: 'p1', span_ids: ['SG_3'] }],
        uncovered: [{ goal_id: 'p1', title: 'Budget review', evidence: 'no covering span' }],
        not_sure: [],
      },
      scope,
    )
    expect(answer.uncovered).toEqual([])
  })

  test('not_sure answers carry the reason and no claim', () => {
    expect(ai_answer_not_sure('too slow')).toEqual({
      answer: '',
      span_ids: [],
      covered: [],
      uncovered: [],
      not_sure: [{ point: 'the question', reason: 'too slow' }],
    })
  })
})
