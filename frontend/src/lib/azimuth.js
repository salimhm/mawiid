// Azimuth, the data guide (architecture §5.3): answers a question from the company's own
// approved views, under the asker's grant. He returns the figure and the view it came from,
// never a figure guessed from the meeting. A refusal is an answer too, shown plainly.

// gate_unconfigured (18 Dec): no company data is connected yet. Every question in the pilot
// gets it; it is expected, not a bug.
export const AZIMUTH_REFUSALS = ['no_view', 'no_grant', 'cap', 'pack_block', 'not_sure', 'gate_unconfigured']

// The label each refusal carries in the panel. The backend's sentence, already in the asker's
// language and complete (what happened, what to do), is shown under it as it is.
// cap: over 50 rows, or the data source took over 3 s.
export const REFUSAL = {
  gate_unconfigured: { label: 'Not connected yet' },
  no_view: { label: 'No approved view' },
  no_grant: { label: 'No access' },
  cap: { label: 'Too broad' },
  pack_block: { label: 'Blocked by a rule' },
  not_sure: { label: 'Not sure' },
}

// What the panel says when POST /azimuth/ask is refused. These are not answers: no card.
export const ASK_ERRORS = {
  'too-many-requests': 'Wait a moment before asking again.',
  'room-closed': 'The meeting has ended.',
  'agents-unavailable': 'Azimuth is unavailable right now.',
  'validation-error': 'Ask with at least 2 and at most 500 characters.',
  forbidden: 'Only people in this meeting can ask Azimuth.',
}

// The server refuses a second question within 3 s (429); the page spaces them out itself.
export const ASK_INTERVAL_MS = 3100
export const QUESTION_MIN = 2
export const QUESTION_MAX = 500

// An Arabic answer reads right to left. language comes from POST /azimuth/ask; the text
// decides when it is missing (an answer read again after a reload).
const ARABIC = /[\u0600-\u06FF]/g
const LATIN = /[A-Za-z\u00C0-\u024F]/g
export function answerDirection(language, text) {
  if (language === 'ar')
    return 'rtl'
  if (language)
    return 'ltr'
  const value = String(text || '')
  return (value.match(ARABIC)?.length || 0) > (value.match(LATIN)?.length || 0) ? 'rtl' : 'ltr'
}

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)

// The answer shape of packages/contracts/src/room.ts (type_azimuth_answer). span is always
// 'none': meeting spans are Anis's evidence, never Azimuth's.
export function isAzimuthAnswer(value) {
  return isRecord(value)
    && typeof value.answer === 'string'
    && (value.view_id === null || typeof value.view_id === 'string')
    && Number.isInteger(value.row_count) && value.row_count >= 0
    && Array.isArray(value.masked_columns) && value.masked_columns.every((column) => typeof column === 'string')
    && value.span === 'none'
    && (value.refusal === null || AZIMUTH_REFUSALS.includes(value.refusal))
}

// mawiid.azimuth.v1, sent to the asker only.
export function isAzimuthEvent(value) {
  return isRecord(value)
    && value.type === 'azimuth.answer'
    && typeof value.room_uid === 'string'
    && typeof value.azimuth_query_uid === 'string'
    && (value.status === 'answered' || value.status === 'failed')
    && (value.view_title === null || value.view_title === undefined || typeof value.view_title === 'string')
    && isAzimuthAnswer(value)
}

// The server's sentence ends with its source line: "Source: Sales by city · 1 row.",
// "Source : Ventes par ville · 1 ligne." or "المصدر: … · 1 صف.". The panel shows the source
// as its own line, so it is split off here. No source line → { body: text, source: null }.
const SOURCE = /\s*(?:Source\s?:|المصدر\s?:)\s*([^]*?)\s*$/u
export function splitSource(text) {
  const value = String(text || '').trim()
  const match = value.match(SOURCE)
  if (!match || match.index === 0)
    return { body: value, source: null }
  return { body: value.slice(0, match.index).trim(), source: match[1].replace(/\.$/, '').trim() || null }
}

// A figure in the sentence: digits with their group separators (space, no-break space,
// comma, dot), a sign, and the unit or currency right after. Code fills these from the rows,
// so they are what the panel lights up. Years alone ("2026") and quarters ("T3", "Q4") stay plain.
const UNIT = '(?:\\s?(?:%|MAD|DH|Dhs?|EUR|€|USD|\\$|GBP|£|k|K|M|Md|bn|درهم|ريال|دولار))?'
const FIGURE = new RegExp(`(?<![\\p{L}\\p{N}])[-+−]?[\\d٠-٩]+(?:[\\s\\u00A0\\u202F,.٬٫][\\d٠-٩]{3})*(?:[.,٫][\\d٠-٩]+)?${UNIT}(?![\\p{L}\\p{N}])`, 'gu')
const isYear = (text) => /^(?:19|20)\d{2}$/.test(text)

export function figureParts(text) {
  const value = String(text || '')
  const parts = []
  let last = 0
  for (const match of value.matchAll(FIGURE)) {
    const figure = match[0]
    if (isYear(figure.trim()))
      continue
    if (match.index > last)
      parts.push({ text: value.slice(last, match.index), figure: false })
    parts.push({ text: figure, figure: true })
    last = match.index + figure.length
  }
  if (last < value.length)
    parts.push({ text: value.slice(last), figure: false })
  return parts
}

export const hasFigure = (text) => figureParts(text).some((part) => part.figure)

// "Azimuth, how much did we sell in Q3?" → "how much did we sell in Q3?". Speech recognition
// writes the name several ways; Arabic: أزيموت / ازيموت / ازيموث. Not a call → null.
// The name alone counts only at the start, as for Anis. This only tells a call from the word
// in a sentence: the question sent is the whole phrase, name included.
const NAME = '(?:azimuth|azimut|azimuthe|azimute|azymuth|azymut|azi muth|ازيموت|ازيموث|أزيموت)'
const CALL = '(?:hey|hi|hello|ok|okay|salut|dis|ya|يا)'
const CALLED = new RegExp(`(?<![\\p{L}\\p{N}])${CALL}\\s+${NAME}(?![\\p{L}\\p{N}])`, 'iu')
const LEADING = new RegExp(`^${NAME}(?![\\p{L}\\p{N}])`, 'iu')

export function azimuthWakeQuery(text) {
  const plain = String(text || '').replace(/[أإآ]/g, 'ا').trim()
  const called = plain.match(CALLED)
  const end = called ? called.index + called[0].length : LEADING.test(plain) ? plain.match(LEADING)[0].length : -1
  if (end < 0)
    return null
  return plain.slice(end).replace(/^[\s,.:!?،-]+/u, '').trim()
}

// An entry as the panel shows it, from GET /azimuth/ask's data or a live event.
export function resultFrom(source) {
  const answer = source?.answer && isRecord(source.answer) ? source.answer : source
  if (!isAzimuthAnswer(answer))
    return null
  return {
    text: answer.answer,
    viewId: answer.view_id,
    viewTitle: typeof source?.view_title === 'string' ? source.view_title : null,
    rowCount: answer.row_count,
    masked: answer.masked_columns,
    refusal: answer.refusal,
  }
}

// What was asked in this tab: questions and their answers, for a reload. Company figures, so
// the tab's own storage only: it is gone when the tab closes.
const KEY = (roomCode) => `mawiid.azimuth.${roomCode}`
const KEEP = 40

export function loadAsked(roomCode) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY(roomCode)) || '[]')
    return Array.isArray(saved) ? saved.filter((entry) => isRecord(entry) && typeof entry.id === 'string' && typeof entry.question === 'string').slice(-KEEP) : []
  } catch {
    return []
  }
}

export function saveAsked(roomCode, entries) {
  try {
    // A question still being sent has no id on the server: nothing to read again after a reload.
    const kept = entries.filter((entry) => entry.uid || entry.status === 'answered').slice(-KEEP)
    sessionStorage.setItem(KEY(roomCode), JSON.stringify(kept))
  } catch {
    // Storage full or blocked: this tab keeps them in memory only.
  }
}
