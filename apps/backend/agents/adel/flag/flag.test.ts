import { describe, expect, test } from 'bun:test'
import { adel_statement, schema_adel_flag, type type_adel_pack } from '@agents/constant/types'
import { adel_detect_run } from '@agents/adel/detect/detect.ai'
import { adel_flag_by_rules, adel_flag_check, adel_flag_drafts } from '@agents/adel/flag/flag.ai'

const pack: type_adel_pack = {
  pack_id: 'pack.gdpr',
  pack_version: '2026.12.0-test',
  forbids_sentiment: true,
  clauses: [
    { clause_id: 'gdpr.art9.health', title: 'Special category data: health', detectors: ['health_terms_en'], severity: 'watch' },
    { clause_id: 'gdpr.art32.financial', title: 'Payment identifiers', detectors: ['card', 'payment_terms_en'], severity: 'high' },
    { clause_id: 'gdpr.art4.contact', title: 'Contact details', detectors: ['email', 'phone', 'card'], severity: 'info' },
  ],
}

const spans = [
  { span_id: 'SG_1', text: 'My card is 4111 1111 1111 1111', language: 'en-US' },
  { span_id: 'SG_2', text: 'She is on sick leave', language: 'en-US' },
  { span_id: 'SG_3', text: 'Nothing to see here', language: 'en-US' },
]
const meeting = new Set(spans.map((span) => span.span_id))
const drafts = adel_flag_drafts(adel_detect_run(spans), pack)
const card = drafts.find((draft) => draft.detector_id === 'card')!

function answer(fields: Record<string, unknown> = {}) {
  return {
    clause_id: 'gdpr.art32.financial',
    severity: 'high',
    span_ids: ['SG_1'],
    statement: adel_statement,
    note: 'A card number was said aloud.',
    certification: false,
    ...fields,
  }
}

describe('adel_flag_drafts', () => {
  test('one draft per detector and phrase, with the clauses that name the detector', () => {
    expect(drafts.map((draft) => [draft.span_id, draft.detector_id])).toEqual([
      ['SG_1', 'card'],
      ['SG_2', 'health_terms_en'],
    ])
    expect(card.clauses.map((clause) => clause.clause_id)).toEqual(['gdpr.art32.financial', 'gdpr.art4.contact'])
  })

  test('a detector no clause names gives no draft', () => {
    expect(adel_flag_drafts(adel_detect_run([{ span_id: 'x', text: 'mail me at a@b.co' }]), { ...pack, clauses: [pack.clauses[0]!] })).toEqual([])
  })
})

describe('adel_flag_check', () => {
  test('a real candidate clause gives a flag in the contract shape', () => {
    const result = adel_flag_check(answer(), card, pack, meeting)
    expect(result.kept).toBe(true)
    if (!result.kept) return
    expect(schema_adel_flag.parse(result.flag)).toEqual(result.flag)
    expect(result.flag).toMatchObject({
      pack_id: 'pack.gdpr',
      pack_version: '2026.12.0-test',
      clause_id: 'gdpr.art32.financial',
      severity: 'high',
      evidence: { span_ids: ['SG_1'] },
      certification: false,
    })
  })

  test('a flag without a real clause is dropped', () => {
    expect(adel_flag_check(answer({ clause_id: 'gdpr.art99.invented' }), card, pack, meeting)).toEqual({ kept: false, reason: 'clause_unknown' })
    // Real in the pack, but not a clause for this detector.
    expect(adel_flag_check(answer({ clause_id: 'gdpr.art9.health' }), card, pack, meeting)).toEqual({ kept: false, reason: 'clause_not_candidate' })
  })

  test('the model cannot certify, change the statement or skip the schema', () => {
    expect(adel_flag_check(answer({ certification: true }), card, pack, meeting)).toEqual({ kept: false, reason: 'schema' })
    expect(adel_flag_check(answer({ statement: 'this is illegal' }), card, pack, meeting)).toEqual({ kept: false, reason: 'schema' })
    expect(adel_flag_check('plain text', card, pack, meeting)).toEqual({ kept: false, reason: 'schema' })
  })

  test('the severity is the clause’s, not the model’s', () => {
    const result = adel_flag_check(answer({ clause_id: 'gdpr.art4.contact', severity: 'high' }), card, pack, meeting)
    expect(result.kept && result.flag.severity).toBe('info')
  })

  test('evidence keeps only phrases of this meeting, and always the phrase that was hit', () => {
    const result = adel_flag_check(answer({ span_ids: ['SG_3', 'SG_other_room'] }), card, pack, meeting)
    expect(result.kept && result.flag.evidence.span_ids).toEqual(['SG_1', 'SG_3'])
    expect(adel_flag_check(answer(), card, pack, new Set(['SG_2']))).toEqual({ kept: false, reason: 'span_unknown' })
  })

  test('a note that repeats the value is replaced by the default note', () => {
    for (const note of ['The card 4111 1111 1111 1111 was read', 'He gave karim@example.com', '']) {
      const result = adel_flag_check(answer({ note }), card, pack, meeting)
      expect(result.kept && result.flag.note).toBe('A payment card number was said. Payment identifiers.')
    }
  })
})

describe('adel_flag_by_rules', () => {
  test('without the model: the most serious candidate clause and the default note', () => {
    const flag = adel_flag_by_rules(card, pack)
    expect(schema_adel_flag.parse(flag)).toEqual(flag)
    expect(flag).toMatchObject({ clause_id: 'gdpr.art32.financial', severity: 'high', evidence: { span_ids: ['SG_1'] }, certification: false })
    expect(flag.note).not.toMatch(/\d{4}/)
  })
})
