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
const packs = [pack]
const drafts = adel_flag_drafts(adel_detect_run(spans), packs)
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
    expect(adel_flag_drafts(adel_detect_run([{ span_id: 'x', text: 'mail me at a@b.co' }]), [{ ...pack, clauses: [pack.clauses[0]!] }])).toEqual([])
  })
})

describe('adel_flag_check', () => {
  test('a real candidate clause gives a flag in the contract shape', () => {
    const result = adel_flag_check(answer(), card, packs, meeting)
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
    expect(adel_flag_check(answer({ clause_id: 'gdpr.art99.invented' }), card, packs, meeting)).toEqual({ kept: false, reason: 'clause_unknown' })
    // Real in the pack, but not a clause for this detector.
    expect(adel_flag_check(answer({ clause_id: 'gdpr.art9.health' }), card, packs, meeting)).toEqual({ kept: false, reason: 'clause_not_candidate' })
  })

  test('the model cannot certify, change the statement or skip the schema', () => {
    expect(adel_flag_check(answer({ certification: true }), card, packs, meeting)).toEqual({ kept: false, reason: 'schema' })
    expect(adel_flag_check(answer({ statement: 'this is illegal' }), card, packs, meeting)).toEqual({ kept: false, reason: 'schema' })
    expect(adel_flag_check('plain text', card, packs, meeting)).toEqual({ kept: false, reason: 'schema' })
  })

  test('the severity is the clause’s, not the model’s', () => {
    const result = adel_flag_check(answer({ clause_id: 'gdpr.art4.contact', severity: 'high' }), card, packs, meeting)
    expect(result.kept && result.flag.severity).toBe('info')
  })

  test('evidence keeps only phrases of this meeting, and always the phrase that was hit', () => {
    const result = adel_flag_check(answer({ span_ids: ['SG_3', 'SG_other_room'] }), card, packs, meeting)
    expect(result.kept && result.flag.evidence.span_ids).toEqual(['SG_1', 'SG_3'])
    expect(adel_flag_check(answer(), card, packs, new Set(['SG_2']))).toEqual({ kept: false, reason: 'span_unknown' })
  })

  test('a note that repeats the value is replaced by the default note', () => {
    for (const note of ['The card 4111 1111 1111 1111 was read', 'He gave karim@example.com', 'The password Sun2024x was read', '']) {
      const result = adel_flag_check(answer({ note }), card, packs, meeting)
      expect(result.kept && result.flag.note).toBe('A payment card number was said. Payment identifiers.')
    }
  })
})

describe('several packs', () => {
  const dora: type_adel_pack = {
    pack_id: 'pack.dora',
    pack_version: '2026.12.0-draft',
    forbids_sentiment: true,
    clauses: [{ clause_id: 'dora.art9.protection', title: 'ICT protection', detectors: ['card'], severity: 'watch' }],
  }

  test('candidates come from every loaded pack, and the flag cites its own pack and version', () => {
    const [draft] = adel_flag_drafts(adel_detect_run([spans[0]!]), [pack, dora])
    expect(draft!.clauses.map((clause) => `${clause.pack_id} ${clause.clause_id}`)).toEqual([
      'pack.gdpr gdpr.art32.financial',
      'pack.gdpr gdpr.art4.contact',
      'pack.dora dora.art9.protection',
    ])
    const result = adel_flag_check(answer({ clause_id: 'dora.art9.protection' }), draft!, [pack, dora], meeting)
    expect(result.kept && [result.flag.pack_id, result.flag.pack_version, result.flag.severity]).toEqual(['pack.dora', '2026.12.0-draft', 'watch'])
  })

  test('a clause of a pack that is not loaded is unknown', () => {
    expect(adel_flag_check(answer({ clause_id: 'dora.art9.protection' }), card, packs, meeting)).toEqual({ kept: false, reason: 'clause_unknown' })
  })
})

describe('adel_flag_by_rules', () => {
  test('without the model: the most serious candidate clause and the default note', () => {
    const flag = adel_flag_by_rules(card)
    expect(schema_adel_flag.parse(flag)).toEqual(flag)
    expect(flag).toMatchObject({ clause_id: 'gdpr.art32.financial', severity: 'high', evidence: { span_ids: ['SG_1'] }, certification: false })
    expect(flag.note).not.toMatch(/\d{4}/)
  })
})
