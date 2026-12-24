// Adel: compliance watch (architecture §5.2). He flags a phrase of the meeting against a
// clause of the loaded pack; he never certifies (red line 4). The flags come from the agents
// service (GET /adel/flag, live on mawiid.adel.v1) and go to the host and moderators only.
// This file only reads and presents them.

export const ADEL_ROLES = ['host', 'moderator']
export const ADEL_SEVERITIES = ['high', 'watch', 'info']
export const ADEL_STATEMENT = 'this pack flags this clause'

export const SEVERITY = {
  high: { label: 'High', rank: 0 },
  watch: { label: 'Watch', rank: 1 },
  info: { label: 'Info', rank: 2 },
}

// Display names of the signed packs and their clauses, for the panel only. The source of truth
// is apps/backend/agents/adel/packs/*.json (adel.test.js checks the two agree). A clause that
// is not listed here, like a client overlay's, shows its clause_id.
export const PACKS = {
  'pack.gdpr': {
    name: 'GDPR',
    scope: 'EU personal data',
    clauses: {
      'gdpr.art9.health': { ref: 'Art. 9', title: 'Special category data (health)' },
      'gdpr.art87.national_id': { ref: 'Art. 87', title: 'National identification number' },
      'gdpr.art32.security': { ref: 'Art. 32', title: 'Security of processing (payment identifiers, credentials)' },
      'gdpr.art33.breach': { ref: 'Art. 33', title: 'Personal data breach, notify the authority within 72 hours' },
      'gdpr.art5.minimisation': { ref: 'Art. 5(1)(c)', title: 'Data minimisation (contact details shared in the meeting)' },
    },
  },
  'pack.dora': {
    name: 'DORA',
    scope: 'Financial operational resilience',
    clauses: {
      'dora.art9.protection': { ref: 'Art. 9', title: 'ICT protection and prevention (credentials and access)' },
      'dora.art17.incident_management': { ref: 'Art. 17', title: 'ICT-related incident management process' },
      'dora.art19.major_incident_reporting': { ref: 'Art. 19', title: 'Reporting of major ICT-related incidents' },
      'dora.art28.third_party_risk': { ref: 'Art. 28', title: 'ICT third-party risk' },
    },
  },
  'pack.nis2': {
    name: 'NIS2',
    scope: 'Essential and important entities',
    clauses: {
      'nis2.art21.risk_measures': { ref: 'Art. 21', title: 'Cybersecurity risk-management measures' },
      'nis2.art23.reporting': { ref: 'Art. 23', title: 'Significant incident, early warning within 24 hours' },
    },
  },
}

export function packName(packId) {
  if (PACKS[packId])
    return PACKS[packId].name
  if (String(packId).startsWith('pack.custom.'))
    return 'Company clauses'
  return String(packId).replace(/^pack\./, '').toUpperCase()
}

export function clauseInfo(packId, clauseId) {
  const known = PACKS[packId]?.clauses[clauseId]
  return known || { ref: null, title: clauseId }
}

// What each detector looks for, in words a host understands. The word lists exist per
// language (fr, en, ar): the language is shown as a tag, not as another kind.
const DETECTORS = {
  card: { label: 'Payment card number', kind: 'card' },
  iban: { label: 'Bank account (IBAN)', kind: 'bank' },
  email: { label: 'Email address', kind: 'contact' },
  phone: { label: 'Phone number', kind: 'contact' },
  ma_cin: { label: 'National ID (CIN)', kind: 'id' },
  secret: { label: 'Password or access key', kind: 'secret' },
  health_terms: { label: 'Health information', kind: 'health' },
  payment_terms: { label: 'Payment details', kind: 'card' },
  security_incident: { label: 'Security incident', kind: 'incident' },
  ict_disruption: { label: 'ICT outage or supplier failure', kind: 'outage' },
}

export function detectorInfo(detectorId) {
  const id = String(detectorId || '')
  const match = id.match(/^(.*)_(fr|en|ar)$/)
  const base = match && DETECTORS[match[1]] ? match[1] : id
  const known = DETECTORS[base]
  return {
    label: known?.label || id.replace(/_/g, ' '),
    kind: known?.kind || 'other',
    language: match && DETECTORS[match[1]] ? match[2].toUpperCase() : null,
  }
}

// The flag shape of packages/contracts/src/room.ts (type_room_event_adel_flag). Anything else
// is dropped: a flag without a clause or with certification is a defect, not a flag.
export function isAdelFlag(value) {
  return typeof value === 'object' && value !== null
    && value.type === 'adel.flag'
    && typeof value.room_uid === 'string'
    && typeof value.flag_id === 'string'
    && typeof value.pack_id === 'string'
    && typeof value.pack_version === 'string'
    && typeof value.clause_id === 'string' && value.clause_id.length > 0
    && ADEL_SEVERITIES.includes(value.severity)
    && typeof value.detector_id === 'string'
    && typeof value.created_at === 'string'
    && typeof value.note === 'string'
    && Array.isArray(value.evidence?.span_ids)
    && value.statement === ADEL_STATEMENT
    && value.certification === false
}

const byTime = (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || (a.flag_id < b.flag_id ? -1 : 1)

// A flag on this person's own question (private: true), in words. Nobody else gets it.
export function questionWarning(flag) {
  const { label } = detectorInfo(flag.detector_id)
  const { ref } = clauseInfo(flag.pack_id, flag.clause_id)
  return `Your question seems to contain: ${label.charAt(0).toLowerCase()}${label.slice(1)} (${packName(flag.pack_id)}${ref ? ` ${ref}` : ''}). Only you see this. The question is kept with the meeting, so avoid putting it in one.`
}

// Adds flags (from the API or the live topic) once each, oldest first.
export function mergeFlags(current, incoming) {
  const known = new Map(current.map((flag) => [flag.flag_id, flag]))
  let changed = false
  for (const flag of incoming) {
    if (!isAdelFlag(flag) || known.has(flag.flag_id))
      continue
    known.set(flag.flag_id, flag)
    changed = true
  }
  return changed ? [...known.values()].sort(byTime) : current
}

export function countBySeverity(flags) {
  const counts = { high: 0, watch: 0, info: 0 }
  for (const flag of flags)
    counts[flag.severity] += 1
  return counts
}

// One card per clause: the same clause flagged three times is one thing to review, with three
// pieces of evidence. Most severe first, then the most recent.
export function groupByClause(flags) {
  const groups = new Map()
  for (const flag of flags) {
    const key = `${flag.pack_id}\n${flag.clause_id}`
    const group = groups.get(key) || { key, pack_id: flag.pack_id, pack_version: flag.pack_version, clause_id: flag.clause_id, severity: flag.severity, flags: [] }
    group.flags.push(flag)
    if (SEVERITY[flag.severity].rank < SEVERITY[group.severity].rank)
      group.severity = flag.severity
    groups.set(key, group)
  }
  return [...groups.values()]
    .map((group) => ({ ...group, latest: group.flags.at(-1) }))
    .sort((a, b) => SEVERITY[a.severity].rank - SEVERITY[b.severity].rank || Date.parse(b.latest.created_at) - Date.parse(a.latest.created_at))
}

// Reviewed flags stay on this device: reviewing is the host's own bookkeeping, not a verdict.
const reviewedKey = (roomCode) => `mawiid.adel.reviewed.${roomCode}`

export function loadReviewed(roomCode) {
  try {
    const saved = JSON.parse(localStorage.getItem(reviewedKey(roomCode)) || '[]')
    return new Set(Array.isArray(saved) ? saved.filter((id) => typeof id === 'string') : [])
  } catch {
    return new Set()
  }
}

export function saveReviewed(roomCode, reviewed) {
  try {
    localStorage.setItem(reviewedKey(roomCode), JSON.stringify([...reviewed].slice(-500)))
  } catch {
    // Storage blocked: reviews hold for this page only.
  }
}
