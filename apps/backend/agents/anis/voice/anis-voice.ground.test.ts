import { describe, expect, test } from 'bun:test'
import { anis_voice_ground, type voice_ground_meeting } from '@agents/anis/voice/anis-voice.ground.ai'
import type { citation_answer } from '@ai/citation.ai'

const meeting: voice_ground_meeting = {
  agenda: [
    { goal_id: 'g_speed', title: 'speed', critical: false, state: 'touched' },
    { goal_id: 'g_traffic', title: 'traffic', critical: true, state: 'touched' },
    { goal_id: 'g_budget', title: 'budget', critical: false, state: 'covered' },
  ],
  people: [
    { display_name: 'Hana Test', in_room: false },
    { display_name: 'Omar Bennani', in_room: true },
  ],
}

// What Qwen3 answered on a real meeting: touched points reported as covered.
const model: citation_answer = {
  answer: 'We did not forget anything. Both agenda points were touched, and there are no uncovered points.',
  span_ids: [],
  covered: [
    { goal_id: 'g_speed', span_ids: ['SG_1'] },
    { goal_id: 'g_traffic', span_ids: ['SG_2'] },
    { goal_id: 'g_budget', span_ids: ['SG_3'] },
  ],
  uncovered: [],
  not_sure: [],
}

describe('anis_voice_ground', () => {
  test('a coverage question is answered from the Clerk, critical points first', () => {
    const answer = anis_voice_ground('Did we forget anything?', model, meeting, 'English')
    expect(answer.answer).toBe('Not covered yet: traffic (critical, only mentioned), speed (only mentioned). Covered: budget.')
    expect(answer.uncovered.map((item) => item.goal_id)).toEqual(['g_traffic', 'g_speed'])
    expect(answer.covered).toEqual([{ goal_id: 'g_budget', span_ids: ['SG_3'] }])
  })

  test('a question about the goals or the agenda gets the same answer from the Clerk', () => {
    expect(anis_voice_ground('What are the goals of this meeting?', model, meeting, 'English').answer).toStartWith('Not covered yet: traffic')
    expect(anis_voice_ground("C'est quoi l'ordre du jour ?", model, meeting, 'French').answer).toStartWith('Pas encore couverts')
    // Without a language given, the question's: French, or Arabic for Arabic letters.
    expect(anis_voice_ground("Qu'est-ce qui reste à couvrir ?", model, meeting).answer).toStartWith('Pas encore couverts')
    expect(anis_voice_ground('شنو باقي ما هضرناش عليه؟', model, meeting).answer).toStartWith('لم تتم تغطيتها بعد')
  })

  test('in French when Anis answers in French', () => {
    const answer = anis_voice_ground("Qu'est-ce qui reste ?", model, meeting, 'French')
    expect(answer.answer).toStartWith('Pas encore couverts: traffic (critique, seulement mentionné)')
  })

  test('all covered, and no agenda', () => {
    const done = { ...meeting, agenda: meeting.agenda.map((item) => ({ ...item, state: 'covered' })) }
    expect(anis_voice_ground('Have we covered everything?', model, done, 'English').answer).toBe('All agenda points are covered.')
    expect(anis_voice_ground('What is left?', model, { ...meeting, agenda: [] }, 'English').answer).toBe('This meeting has no agenda.')
  })

  test('another question keeps its text, but never claims a point the Clerk has not seen covered', () => {
    const answer = anis_voice_ground('What did we say about traffic?', { ...model, answer: 'Traffic does not work.' }, meeting, 'English')
    expect(answer.answer).toBe('Traffic does not work.')
    expect(answer.covered.map((entry) => entry.goal_id)).toEqual(['g_budget'])
  })

  test('who is here comes from presence, not from who spoke', () => {
    const answer = anis_voice_ground('Who is in the meeting?', { ...model, answer: 'Hana Test is in the meeting.', span_ids: ['SG_1'] }, meeting, 'English')
    expect(answer.answer).toBe('In the meeting now: Omar Bennani.')
    expect(answer.span_ids).toEqual([])
    const gone = meeting.people.map((person) => ({ ...person, in_room: false }))
    expect(anis_voice_ground('qui est là ?', model, { ...meeting, people: gone }, 'French').answer).toBe("Personne n'est dans la réunion maintenant.")
  })

  test('presence unknown: the model answer stays', () => {
    const unknown = meeting.people.map((person) => ({ ...person, in_room: null }))
    const answer = anis_voice_ground('Who is here?', { ...model, answer: 'Hana Test spoke.' }, { ...meeting, people: unknown }, 'English')
    expect(answer.answer).toBe('Hana Test spoke.')
  })
})

describe('"left" is about the agenda only when it is not about time or a person', () => {
  const clock: citation_answer = { answer: 'About four minutes.', span_ids: [], covered: [], uncovered: [], not_sure: [] }
  test.each([
    'How many minutes are left?',
    'How much time is remaining?',
    'How long is left?',
    'Combien de temps reste-t-il ?',
    'Il reste combien de minutes ?',
    'ch7al ba9i d lwe9t?',
    'شحال باقي ديال الوقت؟',
    'Who left?',
  ])('%s keeps its own answer', (question) => {
    expect(anis_voice_ground(question, clock, meeting, 'English')).toEqual(clock)
  })
  test.each(['What is left?', 'What remains?', "Qu'est-ce qui reste ?", 'chno ba9i?', 'شنو باقي؟', 'Is there time left to cover the budget?'])('%s gets the Clerk state', (question) => {
    expect(anis_voice_ground(question, clock, meeting, 'English').answer).toStartWith('Not covered yet: traffic')
  })
})
