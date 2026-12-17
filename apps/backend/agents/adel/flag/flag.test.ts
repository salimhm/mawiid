import { describe, expect, test } from 'bun:test'
import { adel_statement, schema_adel_flag, schema_agent_adel_explainer_for, type type_adel_clause, type type_adel_pack } from '@agents/constant/types'
import { adel_detect_run, adel_terms_run } from '@agents/adel/detect/detect.ai'
import { adel_flag_by_rules, adel_flag_check, adel_flag_drafts } from '@agents/adel/flag/flag.ai'

// A test pack on the built-in detectors (the pilot packs use their own words: see below).
const clause = { terms: [] as string[], detectors: [] as type_adel_clause['detectors'], participant_visible: false as const }
const pack: type_adel_pack = {
  pack_id: 'pack.gdpr',
  pack_version: '2026.12.0-test',
  forbids_sentiment: true,
  clauses: [
    { ...clause, clause_id: 'gdpr.art9.health', detectors: ['health_terms_en'], severity: 'watch', host_line: 'This pack flags health information.' },
    { ...clause, clause_id: 'gdpr.art32.financial', detectors: ['card', 'payment_terms_en'], severity: 'high', host_line: 'This pack flags a payment identifier.' },
    { ...clause, clause_id: 'gdpr.art4.contact', detectors: ['email', 'phone', 'card'], severity: 'info', host_line: 'This pack flags contact details.' },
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
  test('one draft per detector and phrase in a pack, with the clauses that name the detector', () => {
    expect(drafts.map((draft) => [draft.span_id, draft.detector_id])).toEqual([
      ['SG_1', 'card'],
      ['SG_2', 'health_terms_en'],
    ])
    expect(card.clauses.map((clause) => clause.clause_id)).toEqual(['gdpr.art32.financial', 'gdpr.art4.contact'])
  })

  test('detectors pointing at the same clause in one phrase and pack are one draft', () => {
    const [draft, ...rest] = adel_flag_drafts(adel_detect_run([{ span_id: 'x', text: 'My card number is 4111 1111 1111 1111', language: 'en-US' }]), packs)
    expect(rest).toEqual([])
    expect(draft).toMatchObject({ detector_id: 'card', detector_ids: ['card', 'payment_terms_en'] })
    expect(draft!.clauses.map((clause) => clause.clause_id)).toEqual(['gdpr.art32.financial', 'gdpr.art4.contact'])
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

  test("a note that repeats the value is replaced by the clause's host_line", () => {
    for (const note of ['The card 4111 1111 1111 1111 was read', 'He gave karim@example.com', 'The password Sun2024x was read', '']) {
      const result = adel_flag_check(answer({ note }), card, packs, meeting)
      expect(result.kept && result.flag.note).toBe('This pack flags a payment identifier.')
    }
  })

  test('a note with a verdict is replaced: Adel flags, he never certifies (red line 4)', () => {
    for (const note of [
      'Sharing a card number like this is illegal.',
      'This meeting is not compliant with GDPR.',
      'This is a violation of Article 32.',
      'Ce partage est non conforme au RGPD.',
      'هاد الشي مخالف للقانون',
      'هذا غير قانوني',
      'The company could be fined for this.',
    ]) {
      const result = adel_flag_check(answer({ note }), card, packs, meeting)
      expect(result.kept && result.flag.note).toBe('This pack flags a payment identifier.')
    }
    // A plain note is kept.
    const plain = adel_flag_check(answer({ note: 'A payment card was read aloud; payment identifiers need protection.' }), card, packs, meeting)
    expect(plain.kept && plain.flag.note).toBe('A payment card was read aloud; payment identifiers need protection.')
  })

  test("a note that names a participant is replaced; other words that contain the name are not", () => {
    const named = adel_flag_check(answer({ note: "Karim's card number was read aloud." }), card, packs, meeting, ['Karim', 'Benali'])
    expect(named.kept && named.flag.note).toBe('This pack flags a payment identifier.')
    const other = adel_flag_check(answer({ note: 'A card was read; quality of controls matters.' }), card, packs, meeting, ['Ali'])
    expect(other.kept && other.flag.note).toBe('A card was read; quality of controls matters.')
  })

  test('health flags always carry the host_line', () => {
    const health = drafts.find((draft) => draft.detector_id === 'health_terms_en')!
    const result = adel_flag_check(
      answer({ clause_id: 'gdpr.art9.health', span_ids: ['SG_2'], note: 'Someone said a colleague is on sick leave.' }),
      health,
      packs,
      meeting,
    )
    expect(result.kept && result.flag.note).toBe('This pack flags health information.')
  })
})

describe('the schema sent to the model', () => {
  test('clause_id can only be one of the candidates', () => {
    const schema = schema_agent_adel_explainer_for(['gdpr.art32.financial', 'gdpr.art4.contact'])
    expect(schema.safeParse(answer()).success).toBe(true)
    expect(schema.safeParse(answer({ clause_id: 'gdpr.art99.invented' })).success).toBe(false)
    expect(schema.safeParse(answer({ clause_id: 'gdpr.art9.health' })).success).toBe(false)
  })
})

describe('several packs', () => {
  const dora: type_adel_pack = {
    pack_id: 'pack.dora',
    pack_version: '2026.12.0-draft',
    forbids_sentiment: true,
    clauses: [{ ...clause, clause_id: 'dora.art9.protection', detectors: ['card'], severity: 'watch', host_line: 'This pack flags an ICT protection risk.' }],
  }

  test('one draft per pack: GDPR does not hide DORA, and each flag cites its own pack and version', () => {
    const both = adel_flag_drafts(adel_detect_run([spans[0]!]), [pack, dora])
    expect(both.map((draft) => [draft.pack_id, draft.clauses.map((clause) => clause.clause_id)])).toEqual([
      ['pack.gdpr', ['gdpr.art32.financial', 'gdpr.art4.contact']],
      ['pack.dora', ['dora.art9.protection']],
    ])
    const dora_draft = both[1]!
    const result = adel_flag_check(answer({ clause_id: 'dora.art9.protection' }), dora_draft, [pack, dora], meeting)
    expect(result.kept && [result.flag.pack_id, result.flag.pack_version, result.flag.severity]).toEqual(['pack.dora', '2026.12.0-draft', 'watch'])
    // A GDPR clause on the DORA draft is not a candidate: each pack decides for itself.
    expect(adel_flag_check(answer(), dora_draft, [pack, dora], meeting)).toEqual({ kept: false, reason: 'clause_not_candidate' })
    expect(both.map((draft) => adel_flag_by_rules(draft).clause_id)).toEqual(['gdpr.art32.financial', 'dora.art9.protection'])
  })

  test('a clause of a pack that is not loaded is unknown', () => {
    expect(adel_flag_check(answer({ clause_id: 'dora.art9.protection' }), card, packs, meeting)).toEqual({ kept: false, reason: 'clause_unknown' })
  })
})

describe('adel_flag_by_rules', () => {
  test("without the model: the most serious candidate clause and its host_line", () => {
    const flag = adel_flag_by_rules(card)
    expect(schema_adel_flag.parse(flag)).toEqual(flag)
    expect(flag).toMatchObject({
      clause_id: 'gdpr.art32.financial',
      severity: 'high',
      evidence: { span_ids: ['SG_1'] },
      certification: false,
      note: 'This pack flags a payment identifier.',
    })
    expect(flag.note).not.toMatch(/\d{4}/)
  })
})

describe("a pack's own words (book §12)", () => {
  const words: type_adel_pack = {
    pack_id: 'pack.gdpr',
    pack_version: '1.0.0-test',
    forbids_sentiment: true,
    clauses: [
      { ...clause, clause_id: 'gdpr.identifier.1', terms: ['passport number'], severity: 'watch', host_line: 'This pack flags a possible government identifier in the meeting.' },
      { ...clause, clause_id: 'gdpr.secret.1', terms: ['mot de passe', 'password is'], detectors: ['secret'], severity: 'high', host_line: 'This pack flags a possible secret spoken into the meeting.' },
    ],
  }
  const drafts_of = (text: string) => {
    const spans = [{ span_id: 'x', text, language: 'en-US' }]
    return adel_flag_drafts([...adel_terms_run(spans, [words]), ...adel_detect_run(spans)], [words])
  }

  test('a term points at its own clause only', () => {
    const [draft, ...rest] = drafts_of('Le mot de passe a changé')
    expect(rest).toEqual([])
    expect(draft).toMatchObject({ detector_id: 'term.gdpr.secret.1', detector_ids: ['term.gdpr.secret.1'] })
    expect(draft!.clauses.map((entry) => entry.clause_id)).toEqual(['gdpr.secret.1'])
    expect(adel_flag_by_rules(draft!)).toMatchObject({ clause_id: 'gdpr.secret.1', severity: 'high', note: 'This pack flags a possible secret spoken into the meeting.' })
  })

  test('two clauses in one phrase are two flags; the same clause twice is one', () => {
    expect(drafts_of('My passport number and the password is Rabat2026!').map((draft) => draft.clauses[0]!.clause_id).sort()).toEqual(['gdpr.identifier.1', 'gdpr.secret.1'])
    expect(drafts_of('Mot de passe, I said the password is in the safe')).toHaveLength(1)
  })

  test('a value and the words for the same clause are one flag, named after the value', () => {
    const [draft, ...rest] = drafts_of('The admin password is Rabat2026!')
    expect(rest).toEqual([])
    expect(draft).toMatchObject({ detector_id: 'secret', detector_ids: ['secret', 'term.gdpr.secret.1'] })
  })

  test('a built-in hit no clause points at gives no flag', () => {
    expect(drafts_of('My card is 4111 1111 1111 1111')).toEqual([])
  })
})
