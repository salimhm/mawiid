import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PACKS, clauseInfo, countBySeverity, detectorInfo, groupByClause, isAdelFlag, mergeFlags, packName, questionWarning } from './adel'

const packsDir = join(import.meta.dir, '../../../apps/backend/agents/adel/packs')

const flag = (overrides = {}) => ({
  type: 'adel.flag',
  room_uid: 'room-1',
  detector_id: 'card',
  created_at: '2026-12-15T10:00:00.000Z',
  flag_id: 'f1',
  pack_id: 'pack.gdpr',
  pack_version: '2026.12.0-draft',
  clause_id: 'gdpr.art32.security',
  severity: 'high',
  evidence: { span_ids: ['SG_1'] },
  statement: 'this pack flags this clause',
  note: 'A payment card number was said aloud.',
  certification: false,
  ...overrides,
})

describe('adel', () => {
  test('the panel names every clause of the signed packs, and only those', () => {
    for (const name of ['gdpr', 'dora', 'nis2']) {
      const pack = JSON.parse(readFileSync(join(packsDir, `${name}.json`), 'utf8'))
      const shown = PACKS[pack.pack_id]
      expect(shown).toBeDefined()
      expect(Object.keys(shown.clauses).sort()).toEqual(pack.clauses.map((clause) => clause.clause_id).sort())
      for (const clause of pack.clauses) {
        const info = shown.clauses[clause.clause_id]
        // The pack title is "<PACK> <ref>: <title>"; the panel shows the parts, sentence-cased.
        expect(clause.title.toLowerCase()).toBe(`${shown.name} ${info.ref}: ${info.title}`.toLowerCase())
      }
    }
  })

  test('only a real flag is accepted: a clause, the fixed statement, never certification', () => {
    expect(isAdelFlag(flag())).toBe(true)
    expect(isAdelFlag(flag({ certification: true }))).toBe(false)
    expect(isAdelFlag(flag({ clause_id: '' }))).toBe(false)
    expect(isAdelFlag(flag({ statement: 'this is a violation' }))).toBe(false)
    expect(isAdelFlag(flag({ severity: 'critical' }))).toBe(false)
    expect(isAdelFlag(flag({ evidence: {} }))).toBe(false)
  })

  test('flags merge once each, oldest first', () => {
    const a = flag({ flag_id: 'a', created_at: '2026-12-15T10:05:00Z' })
    const b = flag({ flag_id: 'b', created_at: '2026-12-15T10:01:00Z' })
    const merged = mergeFlags([a], [b, a, flag({ flag_id: 'bad', certification: true })])
    expect(merged.map((entry) => entry.flag_id)).toEqual(['b', 'a'])
    expect(mergeFlags(merged, [a])).toBe(merged)
  })

  test('one card per clause, most severe first', () => {
    const flags = [
      flag({ flag_id: '1', clause_id: 'gdpr.art5.minimisation', severity: 'info', detector_id: 'email' }),
      flag({ flag_id: '2', clause_id: 'gdpr.art32.security', severity: 'high' }),
      flag({ flag_id: '3', clause_id: 'gdpr.art5.minimisation', severity: 'info', detector_id: 'phone', created_at: '2026-12-15T10:09:00Z' }),
    ]
    const groups = groupByClause(flags)
    expect(groups.map((group) => [group.clause_id, group.flags.length])).toEqual([['gdpr.art32.security', 1], ['gdpr.art5.minimisation', 2]])
    expect(groups[1].latest.flag_id).toBe('3')
    expect(countBySeverity(flags)).toEqual({ high: 1, watch: 0, info: 2 })
  })

  test('detectors and packs read as words, with a fallback for unknown ones', () => {
    expect(detectorInfo('health_terms_ar')).toEqual({ label: 'Health information', kind: 'health', language: 'AR' })
    expect(detectorInfo('iban').kind).toBe('bank')
    expect(detectorInfo('new_detector').label).toBe('new detector')
    expect(packName('pack.custom.acme')).toBe('Company clauses')
    expect(clauseInfo('pack.custom.acme', 'acme.c1')).toEqual({ ref: null, title: 'acme.c1' })
  })
})

describe('questionWarning', () => {
  test('says what was found and that nobody else sees it, never the value', () => {
    const text = questionWarning({ detector_id: 'secret', pack_id: 'pack.gdpr', clause_id: 'gdpr.art32.security' })
    expect(text).toContain('password or access key (GDPR Art. 32)')
    expect(text).toContain('Only you see this')
  })
})
