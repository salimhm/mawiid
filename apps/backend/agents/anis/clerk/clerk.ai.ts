// The Clerk: rules, no model (MAWIID-AI-BOOK §7.1, which wins over the MVP1 guideline). A port of analyze(),
// dueNudges() and wakeQuery() from frontend/src/lib/anis.js, with the same thresholds, so the
// server and the browser preview agree. It keeps working when the model is busy or down.
//
//   brief      = { goal, minutes, items: [{ key, title, hints, critical }] }
//   segment    = { id, speaker_id, text, at }   (id: transcript_segment_id; at: meeting second)
//   hints      = the cues the host typed, separated by commas
//   item state = 'covered' (a phrase has a cue), 'touched' (a phrase shares three words with the
//                title), 'open' (neither)

export type clerk_item = { key: string; title: string; hints: string; critical: boolean }
export type clerk_brief = { goal: string; minutes: number; items: clerk_item[] }
// confidence: how sure speech-to-text was (0 to 1); null or absent when it did not say.
export type clerk_segment = { id: string; speaker_id: number; text: string; at: number; confidence?: number | null }
export type clerk_state = 'open' | 'touched' | 'covered'

export type clerk_item_analysis = clerk_item & {
  keywords: string[]
  state: clerk_state
  hits: number
  speakers: number
  span_ids: string[]
  first_at: number | null
  last_at: number | null
  recent: number
}

export type clerk_analysis = {
  items: clerk_item_analysis[]
  current: clerk_item_analysis | null
  covered: clerk_item_analysis[]
  open: clerk_item_analysis[]
  critical_open: clerk_item_analysis[]
  progress: number
}

export type clerk_alert_kind = 'goal_open'
// The goal an alert is about: always one, always open.
export type clerk_alert_goal = { goal_id: string; title: string; state: 'open' | 'touched' }
export type clerk_alert = {
  kind: clerk_alert_kind
  severity: 'warn' | 'alert'
  title: string
  text: string
  item_keys: string[]
  goals: clerk_alert_goal[]
  minutes_left: number
}

// A phrase heard with less confidence than this is saved, and is not coverage.
export const clerk_confidence_floor = 0.45
// Without a cue, a phrase must share this many content words with the title to touch a point.
export const clerk_touched_words = 3
// "Now discussing": the point most talked about in this recent window.
const clerk_current_window_s = 120

const STOPWORDS = new Set(
  `
a an the and or but if of to in on at by for with from as is are was were be been being it its
this that these those there here we you i he she they them our your my me us do does did done
have has had not no yes so than then too very can could will would should shall may might must
just about into over under again also any some all each more most other such only own same
what which who whom whose when where why how let lets get got go going make made say said
talk talked talking discuss discussed discussing cover covered point points topic topics item
le la les un une des du de et ou mais donc or ni car est sont etait etre a au aux ce cet cette ces
il elle ils elles on nous vous je tu me te se sa son ses leur leurs mon ma mes ton ta tes notre votre
pour par avec sans sur sous dans en que qui quoi dont ou pas ne plus tres bien aussi comme
في من على إلى الى عن مع هذا هذه ذلك تلك هو هي هم نحن أنا انا انت أنت ما لا لم لن قد كان كانت و او أو ثم
`
    .split(/\s+/)
    .filter(Boolean),
)

// Lowercase, no accents, no punctuation; Arabic letters are kept (only their short vowel
// marks go, like accents).
export function clerk_normalize(text: unknown) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[̀-ًͯ-ٰٟ]/g, '')
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

// A light stem, so "budgets", "budgeting" and "budget" meet.
function stem(word: string) {
  if (word.length <= 4 || /[؀-ۿ]/.test(word)) return word.replace(/^ال(?=.{3,})/, '')
  return word.replace(/(ations?|ements?|ments?|ings?|ies|es|ed|ly|s)$/, '') || word
}

export function clerk_content_words(text: unknown) {
  return clerk_normalize(text)
    .split(' ')
    .filter((word) => word && (word.length > 2 || /\d/.test(word)) && !STOPWORDS.has(word))
    .map(stem)
}

const same_word = (a: string, b: string) =>
  a === b ||
  (a.length >= 3 &&
    b.length >= 3 &&
    (a.startsWith(b) || b.startsWith(a)) &&
    Math.abs(a.length - b.length) <= (Math.min(a.length, b.length) >= 4 ? 3 : 2))

// \b only knows Latin letters; this word boundary also works for Arabic.
const words = (source: string, flags = 'u') => new RegExp(`(?<![\\p{L}\\p{N}])(?:${source})(?![\\p{L}\\p{N}])`, flags)

const title_words = (item: clerk_item) => [...new Set(clerk_content_words(item.title))]
const hint_words = (item: clerk_item) => [...new Set(clerk_cues(item).flatMap(clerk_content_words))]

// A phrase or a cue as whole words, so "bridge" is not found in "bridges". Arabic words match
// with or without their article.
const whole_words = (text: unknown) =>
  clerk_normalize(text)
    .split(' ')
    .map((word) => word.replace(/^ال(?=.{3,})/, ''))
    .join(' ')

const cue_separator = /[,،;\n]/

// The cues the host typed for a point: "bridge, 75", "20 novembre". One is enough to cover it.
export function clerk_cues(item: clerk_item) {
  return [...new Set(String(item.hints || '').split(cue_separator).map(whole_words).filter(Boolean))]
}

// The cue, as typed, that a phrase contains: what the host sees next to it. Null without one.
export function clerk_heard_cue(hints: string, text: string) {
  const phrase = ` ${whole_words(text)} `
  return String(hints || '').split(cue_separator).map((cue) => cue.trim()).find((cue) => whole_words(cue) && phrase.includes(` ${whole_words(cue)} `)) ?? null
}

// The words that stand for an agenda point: those of its title and of its cues.
export function clerk_item_keywords(item: clerk_item) {
  return [...new Set([...title_words(item), ...hint_words(item)])]
}

function match_count(keywords: string[], phrase_words: string[]) {
  return keywords.filter((keyword) => phrase_words.some((word) => same_word(keyword, word))).length
}

// "Anis" and "أنيس" (the text has أ turned into ا first, so انيس covers both spellings).
const NAME = '(?:anis|aniss|انيس)'
const CALL = '(?:hey|hi|hello|ok|okay|salut|ya|يا)'
const CALLED = words(`${CALL}\\s+${NAME}`, 'iu')
const LEADING = new RegExp(`^${NAME}(?![\\p{L}\\p{N}])`, 'iu')

// "Hey Anis, did we cover the budget?" → "did we cover the budget?". Not a call → null.
// Questions to Anis are not meeting content, so the Clerk skips them.
export function clerk_wake_query(text: unknown) {
  const plain = String(text || '')
    .replace(/[أإآ]/g, 'ا')
    .trim()
  const called = plain.match(CALLED)
  const leading = plain.match(LEADING)
  const end = called ? called.index! + called[0].length : leading ? leading[0].length : -1
  if (end < 0) return null
  return plain
    .slice(end)
    .replace(/^[\s,.:!?،-]+/u, '')
    .trim()
}

const azimuth_name = '(?:azimuth|azimut|ازيموت|ازيموث)'
const azimuth_called = words(`${CALL}\\s+${azimuth_name}`, 'iu')
const azimuth_leading = new RegExp(`^${azimuth_name}(?![\\p{L}\\p{N}])`, 'iu')

export function clerk_azimuth_query(text: unknown) {
  const plain = String(text || '')
    .replace(/[أإآ]/g, 'ا')
    .trim()
  const called = plain.match(azimuth_called)
  const leading = plain.match(azimuth_leading)
  const end = called ? called.index! + called[0].length : leading ? leading[0].length : -1
  if (end < 0) return null
  return plain
    .slice(end)
    .replace(/^[\s,.:!?،-]+/u, '')
    .trim()
}

export function clerk_agent_question(text: unknown) {
  return clerk_wake_query(text) !== null || clerk_azimuth_query(text) !== null
}

// What the Clerk counts for one agenda point, phrase by phrase. Kept between runs so a long
// meeting is not re-read every 15 s: only the phrases saved since the last run are added
// (clerk_tally with `from`). span_ids and hit_ats can be bounded: the first span id (the one that
// covered the point) and the latest are kept.
export type clerk_tally = {
  hits: number
  // A cue was heard: the point is covered, and span_ids are the phrases that had one.
  cue: boolean
  speakers: number[]
  span_ids: string[]
  first_at: number | null
  last_at: number | null
  hit_ats: number[]
}
// signature: the brief's words the counts depend on. Another title or hint starts over.
export type clerk_progress = { signature: string; tallies: clerk_tally[] }
export type clerk_tally_limits = { span_ids?: number; hit_ats?: number }

export function clerk_brief_signature(brief: clerk_brief) {
  return JSON.stringify(brief.items.map((item) => [item.key, item.title, item.hints]))
}

const empty_tally = (): clerk_tally => ({ hits: 0, cue: false, speakers: [], span_ids: [], first_at: null, last_at: null, hit_ats: [] })

// Adds phrases to the counts (from scratch without `from`, or when the brief's words changed).
export function clerk_tally(
  brief: clerk_brief,
  transcript: clerk_segment[],
  from?: clerk_progress,
  limits: clerk_tally_limits = {},
): clerk_progress {
  const signature = clerk_brief_signature(brief)
  const tallies =
    from && from.signature === signature && from.tallies.length === brief.items.length
      ? from.tallies.map((tally) => ({ ...tally, speakers: [...tally.speakers], span_ids: [...tally.span_ids], hit_ats: [...tally.hit_ats] }))
      : brief.items.map(empty_tally)
  const matchers = brief.items.map((item) => ({ cues: clerk_cues(item), title: title_words(item) }))
  for (const segment of transcript) {
    if (clerk_agent_question(segment.text)) continue
    if (typeof segment.confidence === 'number' && segment.confidence < clerk_confidence_floor) continue
    const phrase_words = clerk_content_words(segment.text)
    const phrase = ` ${whole_words(segment.text)} `
    for (const [index, { cues, title }] of matchers.entries()) {
      const cue = cues.some((value) => phrase.includes(` ${value} `))
      if (!cue && match_count(title, phrase_words) < clerk_touched_words) continue
      const tally = tallies[index]!
      tally.hits++
      if (!tally.speakers.includes(segment.speaker_id)) tally.speakers.push(segment.speaker_id)
      // The first cue starts the evidence over: phrases that only touched the point do not cover it.
      if (cue && !tally.cue) {
        tally.cue = true
        tally.span_ids = []
      }
      if (cue || !tally.cue) tally.span_ids.push(segment.id)
      tally.hit_ats.push(segment.at)
      if (limits.span_ids !== undefined && tally.span_ids.length > limits.span_ids) tally.span_ids.splice(1, tally.span_ids.length - limits.span_ids)
      if (limits.hit_ats !== undefined && tally.hit_ats.length > limits.hit_ats) tally.hit_ats.splice(0, tally.hit_ats.length - limits.hit_ats)
      tally.first_at = tally.first_at === null ? segment.at : Math.min(tally.first_at, segment.at)
      tally.last_at = tally.last_at === null ? segment.at : Math.max(tally.last_at, segment.at)
    }
  }
  return { signature, tallies }
}

// The coverage of the brief from the counts, at meeting second `now`.
export function clerk_result(brief: clerk_brief, progress: clerk_progress, now = 0): clerk_analysis {
  const items = brief.items.map((item, index) => {
    const tally = progress.tallies[index] ?? empty_tally()
    const state: clerk_state = tally.cue ? 'covered' : tally.hits > 0 ? 'touched' : 'open'
    return {
      ...item,
      keywords: clerk_item_keywords(item),
      state,
      hits: tally.hits,
      speakers: tally.speakers.length,
      span_ids: [...tally.span_ids],
      first_at: tally.first_at,
      last_at: tally.last_at,
      recent: tally.hit_ats.filter((at) => now - at <= clerk_current_window_s).length,
    }
  })

  // The point heard most recently, among those heard in the last two minutes.
  const current =
    items.filter((item) => item.recent > 0).sort((a, b) => (b.last_at ?? 0) - (a.last_at ?? 0) || b.recent - a.recent)[0] ?? null
  const covered = items.filter((item) => item.state === 'covered')
  const open = items.filter((item) => item.state !== 'covered')
  const critical_open = open.filter((item) => item.critical)
  return { items, current, covered, open, critical_open, progress: items.length ? covered.length / items.length : 0 }
}

// Compares the whole transcript with the brief (the browser's analyze()).
export function clerk_analyze(brief: clerk_brief, transcript: clerk_segment[], now = 0): clerk_analysis {
  return clerk_result(brief, clerk_tally(brief, transcript), now)
}

const minutes_text = (minutes: number) => `${minutes} minute${minutes === 1 ? '' : 's'}`

// How long before the planned end a goal still open is flagged (book §8: 420 seconds). Per
// install: ANIS_WARN_SECONDS.
export function clerk_warn_seconds(env: Record<string, string | undefined> = process.env) {
  const seconds = Number(env.ANIS_WARN_SECONDS)
  return env.ANIS_WARN_SECONDS && Number.isFinite(seconds) && seconds > 0 && seconds <= 7200 ? seconds : 420
}

// The one time alert: a card for each goal still open 7 minutes before the planned end or later,
// critical first, once per goal and meeting (fired: the goals that had theirs). A touched goal
// is not open.
export function clerk_due_alerts(
  brief: clerk_brief,
  analysis: clerk_analysis,
  elapsed: number | null,
  fired: ReadonlySet<string> = new Set(),
  warn_seconds = clerk_warn_seconds(),
): clerk_alert[] {
  const planned = (brief.minutes || 0) * 60
  if (!planned || elapsed == null || elapsed < planned - warn_seconds) return []
  const left = planned - elapsed
  const minutes_left = left > 0 ? Math.max(1, Math.round(left / 60)) : 0
  return analysis.items
    .filter((item) => item.state === 'open' && !fired.has(item.key))
    .sort((a, b) => Number(b.critical) - Number(a.critical))
    .map((item) => ({
      kind: 'goal_open' as const,
      severity: item.critical ? ('alert' as const) : ('warn' as const),
      title: minutes_left ? `${minutes_text(minutes_left)} left` : 'Planned time is over',
      text: `“${item.title}” is still open.${item.critical ? ' It is marked critical.' : ''}`,
      item_keys: [item.key],
      goals: [{ goal_id: item.key, title: item.title, state: 'open' as const }],
      minutes_left,
    }))
}
