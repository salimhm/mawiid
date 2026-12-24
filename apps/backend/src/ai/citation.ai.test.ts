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

  // Live check on Qwen3 (24 Dec): "…1.9 million, as stated, and." from "as stated in SG_1, SG_2, and SG_3."
  test('a list of ids leaves no joining word or pointer behind', () => {
    const ids = ['FR_1', 'FR_2', 'FR_3', 'DA_1', 'DA_3']
    expect(citation_clean_text('The team agreed to approve the budget at 1.9 million, as stated in FR_1, FR_2, and FR_3.', ids)).toBe('The team agreed to approve the budget at 1.9 million.')
    expect(citation_clean_text('We decided to validate the budget at 1.9 million. It was confirmed in FR_1, FR_2, and FR_3.', ids)).toBe('We decided to validate the budget at 1.9 million.')
    expect(citation_clean_text('Le budget est validé, comme indiqué dans FR_1 et FR_3.', ids)).toBe('Le budget est validé.')
    expect(citation_clean_text('تمت المصادقة على الميزانية في DA_1 و DA_3.', ids)).toBe('تمت المصادقة على الميزانية.')
    // Words that end in "et", "ou" or "and" are not joining words.
    expect(citation_clean_text('On reste dans le Budget (FR_3). Rendez-vous chez Toutou.', ids)).toBe('On reste dans le Budget. Rendez-vous chez Toutou.')
    expect(citation_clean_text('We discussed the budget and hiring.', ids)).toBe('We discussed the budget and hiring.')
  })

  // Live check on Qwen3 answering in French and Darija (24 Dec): pointers to "the phrase" with no id.
  test('a pointer to the sources goes, in English, French and Arabic', () => {
    const ids = ['FR_5', 'DA_3']
    expect(citation_clean_text('Youssef B doit préparer le plan de recrutement, comme indiqué dans la phrase.', ids)).toBe('Youssef B doit préparer le plan de recrutement.')
    expect(citation_clean_text("Le montant est fixé à 1,9 million, tel que mentionné dans les phrases de l'ordre.", ids)).toBe('Le montant est fixé à 1,9 million.')
    expect(citation_clean_text('The budget was validated, as stated in the transcript.', ids)).toBe('The budget was validated.')
    expect(citation_clean_text('We decided to validate the 2027 budget at 1 900 000. This was confirmed in the phrases.', ids)).toBe('We decided to validate the 2027 budget at 1 900 000.')
    expect(citation_clean_text('صادقنا على الميزانية فـ DA_3، وتم التصديق عليها بحسب المحادثة.', ids)).toBe('صادقنا على الميزانية، وتم التصديق عليها.')
    expect(citation_clean_text('Cela a été confirmé par Salma H à la minute 3, avec les phrases.', ids)).toBe('Cela a été confirmé par Salma H à la minute 3.')
    expect(citation_clean_text("Salma H finalized the amount. Goal_id 'p1', 'Budget 2027', is covered.", ['p1'])).toBe("Salma H finalized the amount. 'Budget 2027', is covered.")
    // Not a pointer: kept.
    expect(citation_clean_text('Le budget reste comme indiqué.', ids)).toBe('Le budget reste comme indiqué.')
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
