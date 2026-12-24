import { describe, expect, test } from 'bun:test'
import { REFUSAL, answerDirection, azimuthWakeQuery, figureParts, hasFigure, isAzimuthAnswer, isAzimuthEvent, resultFrom, splitSource } from './azimuth'

const answer = {
  question_id: 'q1',
  answer: 'Au T3 2026, Casablanca a vendu 4 812 300 MAD. Source : Ventes par ville et trimestre · 1 ligne.',
  view_id: 'sales_by_city_quarter',
  grant_id: 'grant_1',
  query_id: 'q_1',
  row_count: 1,
  masked_columns: [],
  span: 'none',
  refusal: null,
}
const event = { type: 'azimuth.answer', room_uid: 'r1', azimuth_query_uid: 'u1', status: 'answered', view_title: 'Ventes par ville et trimestre', ...answer }

const figures = (text) => figureParts(text).filter((part) => part.figure).map((part) => part.text)

describe('azimuth contract', () => {
  test('accepts the answer and the live event of packages/contracts/src/room.ts', () => {
    expect(isAzimuthAnswer(answer)).toBe(true)
    expect(isAzimuthEvent(event)).toBe(true)
    expect(isAzimuthEvent({ ...event, status: 'failed', refusal: 'not_sure', view_id: null, query_id: null, row_count: 0 })).toBe(true)
  })

  test('accepts gate_unconfigured, the refusal every pilot question gets (18 Dec)', () => {
    const refusal = { ...event, view_title: null, answer: "Azimuth n'est pas encore connecté aux données de l'entreprise. Je n'estime pas de chiffres à partir de la réunion.", view_id: null, grant_id: null, query_id: null, row_count: 0, refusal: 'gate_unconfigured' }
    expect(isAzimuthEvent(refusal)).toBe(true)
    expect(resultFrom(refusal)).toMatchObject({ refusal: 'gate_unconfigured', viewTitle: null, rowCount: 0 })
    expect(hasFigure(refusal.answer)).toBe(false)
    for (const kind of ['gate_unconfigured', 'no_view', 'no_grant', 'cap', 'not_sure', 'pack_block'])
      expect(REFUSAL[kind].label).toBeString()
  })

  test('drops anything else', () => {
    expect(isAzimuthEvent({ ...event, type: 'anis.answer' })).toBe(false)
    expect(isAzimuthEvent({ ...event, status: 'pending' })).toBe(false)
    expect(isAzimuthEvent({ ...event, refusal: 'guess' })).toBe(false)
    // Meeting spans are Anis's evidence: an Azimuth answer citing one is a defect.
    expect(isAzimuthEvent({ ...event, span: ['SG_1'] })).toBe(false)
    expect(isAzimuthEvent({ ...event, row_count: -1 })).toBe(false)
    expect(isAzimuthEvent({ ...event, masked_columns: 'name' })).toBe(false)
  })

  test('reads GET /azimuth/ask data and live events the same way', () => {
    const fromGet = resultFrom({ azimuth_query_uid: 'u1', status: 'answered', answer })
    const fromLive = resultFrom(event)
    expect(fromGet).toMatchObject({ viewId: 'sales_by_city_quarter', rowCount: 1, refusal: null, viewTitle: null })
    expect(fromLive.viewTitle).toBe('Ventes par ville et trimestre')
    expect(resultFrom({ status: 'pending', answer: null })).toBe(null)
  })
})

describe('azimuth answer text', () => {
  test('splits the source line off, in English, French and Arabic', () => {
    expect(splitSource(answer.answer)).toEqual({ body: 'Au T3 2026, Casablanca a vendu 4 812 300 MAD.', source: 'Ventes par ville et trimestre · 1 ligne' })
    expect(splitSource('In Q3, Rabat sold 1,200 MAD. Source: Sales by city · top 5 rows.').source).toBe('Sales by city · top 5 rows')
    expect(splitSource('باعت الدار البيضاء 4.812.300 درهم. المصدر: المبيعات · 1 صف.').body).toBe('باعت الدار البيضاء 4.812.300 درهم.')
    // A refusal has no source line.
    expect(splitSource("No approved view answers this question. I don't estimate figures from the meeting.").source).toBe(null)
  })

  test('lights up the figures, not the years or quarters', () => {
    // fr-FR groups with a narrow no-break space (U+202F), as Intl formats it on the server.
    const fr = `Au T3 2026, Casablanca a vendu ${(4812300).toLocaleString('fr-FR')} MAD.`
    expect(figures(fr)).toEqual([`${(4812300).toLocaleString('fr-FR')} MAD`])
    expect(figures('In Q3 2026, Rabat sold 1,204,500.50 MAD and Fès 980 MAD.')).toEqual(['1,204,500.50 MAD', '980 MAD'])
    expect(figures('Margin rose to 12.5% in 2025.')).toEqual(['12.5%'])
    expect(figures('باعت الدار البيضاء 4.812.300 درهم')).toEqual(['4.812.300 درهم'])
    expect(hasFigure('No approved view answers this question.')).toBe(false)
    expect(figureParts('a 1 b').map((part) => part.text).join('')).toBe('a 1 b')
  })
})

describe('azimuth wake word', () => {
  test('a call by name gives the question', () => {
    expect(azimuthWakeQuery('Azimuth, how much did we sell in Q3?')).toBe('how much did we sell in Q3?')
    expect(azimuthWakeQuery('Hey Azimut combien de ventes au T3 ?')).toBe('combien de ventes au T3 ?')
    expect(azimuthWakeQuery('أزيموت شحال المبيعات؟')).toBe('شحال المبيعات؟')
    expect(azimuthWakeQuery('Azimuth.')).toBe('')
  })

  test('the word inside a sentence is not a call', () => {
    expect(azimuthWakeQuery('The azimuth of the antenna is wrong')).toBe(null)
    expect(azimuthWakeQuery('Anis, did we cover the budget?')).toBe(null)
    expect(azimuthWakeQuery('')).toBe(null)
  })
})

describe('azimuth answer direction', () => {
  test('an Arabic answer reads right to left', () => {
    expect(answerDirection('ar', 'whatever')).toBe('rtl')
    expect(answerDirection('fr', 'Au T3 2026, Casablanca a vendu 4 812 300 MAD.')).toBe('ltr')
    // Read again after a reload, with no language kept: the text decides.
    expect(answerDirection(undefined, 'باعت الدار البيضاء 4.812.300 درهم. المصدر: المبيعات · 1 صف.')).toBe('rtl')
    expect(answerDirection(undefined, 'In Q3, Rabat sold 1,200 MAD.')).toBe('ltr')
  })
})
