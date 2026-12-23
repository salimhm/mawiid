import { describe, expect, test } from 'bun:test'
import { ai_answer_not_sure, ai_citation_check, citation_clean_text } from '@ai/citation.ai'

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
    // SG_1 is real, so the text is kept with that citation only.
    expect(answer.answer).toBe('Hiring was agreed.')
    expect(answer.not_sure).toEqual([
      { point: 'Budget review', reason: 'citation' },
      { point: 'the answer', reason: 'citation' },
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

  test('an answer citing points this meeting does not have is not shown (seen with Qwen3)', () => {
    const invented = ai_citation_check(
      { answer: 'We covered Q1 sales.', span_ids: [], covered: [{ goal_id: '1', span_ids: ['12345'] }], uncovered: [], not_sure: [] },
      scope,
    )
    expect(invented.answer.answer).toBe('')
    expect(invented.answer.not_sure[0]).toEqual({ point: 'the answer', reason: 'citation' })
  })

  test('ids are taken out of the text people read (as Qwen3 wrote them)', () => {
    const ids = ['SG_f95a1d5141d0', 'pmxgf9khn1', 'pmxgf8qfr0', 'p1']
    expect(citation_clean_text("We covered 'responsive' with the span_id SG_f95a1d5141d0, where costs were fine.", ids)).toBe("We covered 'responsive', where costs were fine.")
    expect(citation_clean_text("The point 'responsive' (goal_id: pmxgf9khn1) was touched, with evidence from span_id SG_f95a1d5141d0.", ids)).toBe("The point 'responsive' was touched.")
    expect(citation_clean_text("Le point 'summary' avec le goal_id 'pmxgf8qfr0' est resté ouvert.", ids)).toBe("Le point 'summary' est resté ouvert.")
    expect(citation_clean_text('Le point « summary » avec le goal_id « pmxgf8qfr0 » est resté ouvert.', ids)).toBe('Le point « summary » est resté ouvert.')
    expect(citation_clean_text("'responsive' was touched but not fully covered, cited span_id SG_f95a1d5141d0.", ids)).toBe("'responsive' was touched but not fully covered.")
    expect(citation_clean_text("'responsive' was touched, as cited by span_id SG_f95a1d5141d0.", ids)).toBe("'responsive' was touched.")
    // A short id is removed only as a whole word.
    expect(citation_clean_text('Step p12 and the p1 budget.', ids)).toBe('Step p12 and the budget.')
    expect(citation_clean_text('Yes, the budget was reviewed: costs are fine.', ids)).toBe('Yes, the budget was reviewed: costs are fine.')
    // The preposition an id leaves behind goes too (seen with Qwen3), and only then.
    expect(citation_clean_text("We said 'the traffic doesn't work.' This was covered in SG_f95a1d5141d0.", ids)).toBe("We said 'the traffic doesn't work.' This was covered.")
    expect(citation_clean_text('Le budget est validé dans SG_f95a1d5141d0.', ids)).toBe('Le budget est validé.')
    expect(citation_clean_text('Please come in.', ids)).toBe('Please come in.')
  })

  test('a sentence that only gave the source goes with its id (seen with Qwen3)', () => {
    const clean = (text: string) => citation_clean_text(text, ['SG_1', 'p1'])
    expect(clean('The training will cost 4000 euros. This information is cited in span_id SG_1.')).toBe('The training will cost 4000 euros.')
    expect(clean('It starts on Monday. This is stated in SG_1. Bring a laptop.')).toBe('It starts on Monday. Bring a laptop.')
    expect(clean('La formation coûte 4000 euros. Cette information est citée dans SG_1.')).toBe('La formation coûte 4000 euros.')
    // Sentences that say something, or that the model wrote that way, stay.
    expect(clean('The budget was confirmed in SG_1.')).toBe('The budget was confirmed.')
    expect(clean('Karim agreed (SG_1). This was confirmed.')).toBe('Karim agreed. This was confirmed.')
  })

  test('the not_sure placeholder is not shown as an answer', () => {
    for (const placeholder of ['not_sure', 'no_sure', 'Not sure.', 'n/a']) {
      const { answer } = ai_citation_check({ answer: placeholder, span_ids: [], covered: [], uncovered: [], not_sure: [] }, scope)
      expect(answer.answer).toBe('')
    }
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
