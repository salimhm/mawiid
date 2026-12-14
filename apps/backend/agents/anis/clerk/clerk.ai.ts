// The Clerk: rules, no model (AI agents guideline §2.4, §6.1). A port of analyze(),
// dueNudges() and wakeQuery() from frontend/src/lib/anis.js, with the same thresholds, so the
// server and the browser preview agree. It keeps working when the model is busy or down.
//
//   brief      = { goal, minutes, items: [{ key, title, hints, critical }] }
//   segment    = { id, speaker_id, text, at }   (id: transcript_segment_id; at: meeting second)
//   item state = 'open' (not heard yet), 'touched' (mentioned), 'covered' (discussed)

export type clerk_item = { key: string; title: string; hints: string; critical: boolean }
export type clerk_brief = { goal: string; minutes: number; items: clerk_item[] }
export type clerk_segment = { id: string; speaker_id: number; text: string; at: number }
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

export type clerk_alert_kind = 'halfway' | 'closing' | 'overtime'
// The goals an alert is about, as the guideline's alert shape names them (§6.1): goal_id,
// title and state (never covered: an alert is about what is still open).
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

const alert_goals = (items: clerk_item_analysis[]): clerk_alert_goal[] =>
  items.map((item) => ({ goal_id: item.key, title: item.title, state: item.state === 'touched' ? 'touched' : 'open' }))

// A point counts as discussed after this many phrases about it, or after two phrases by
// two different people (a back and forth).
export const clerk_covered_hits = 3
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
const hint_words = (item: clerk_item) => [...new Set(String(item.hints || '').split(',').flatMap(clerk_content_words))]

// The words that stand for an agenda point: those of its title, and the hints written for
// it (other words people may use for it).
export function clerk_item_keywords(item: clerk_item) {
  return [...new Set([...title_words(item), ...hint_words(item)])]
}

function match_count(keywords: string[], phrase_words: string[]) {
  return keywords.filter((keyword) => phrase_words.some((word) => same_word(keyword, word))).length
}

// A long title needs two of its words in a phrase, so one common word ("date", "app")
// does not count as the topic. A hint is chosen on purpose: one is enough.
function needed(keywords: string[]) {
  return keywords.length >= 3 ? 2 : 1
}

function mentions(item: clerk_item, phrase_words: string[]) {
  const title = title_words(item)
  return match_count(hint_words(item), phrase_words) > 0 || (title.length > 0 && match_count(title, phrase_words) >= needed(title))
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
// meeting is not re-read every 30 s: only the phrases saved since the last run are added
// (clerk_tally with `from`). span_ids and hit_ats can be bounded: the run keeps what it saves.
export type clerk_tally = {
  hits: number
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

const empty_tally = (): clerk_tally => ({ hits: 0, speakers: [], span_ids: [], first_at: null, last_at: null, hit_ats: [] })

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
  const matchers = brief.items.map((item) => ({ item, any: clerk_item_keywords(item).length > 0 }))
  for (const segment of transcript) {
    if (clerk_agent_question(segment.text)) continue
    const phrase_words = clerk_content_words(segment.text)
    for (const [index, { item, any }] of matchers.entries()) {
      if (!any || !mentions(item, phrase_words)) continue
      const tally = tallies[index]!
      tally.hits++
      if (!tally.speakers.includes(segment.speaker_id)) tally.speakers.push(segment.speaker_id)
      tally.span_ids.push(segment.id)
      tally.hit_ats.push(segment.at)
      if (limits.span_ids !== undefined && tally.span_ids.length > limits.span_ids) tally.span_ids.splice(0, tally.span_ids.length - limits.span_ids)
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
    const state: clerk_state =
      tally.hits === 0
        ? 'open'
        : tally.hits >= clerk_covered_hits || (tally.hits >= 2 && tally.speakers.length >= 2)
          ? 'covered'
          : 'touched'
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
const list = (titles: string[]) => (titles.length <= 1 ? titles.join('') : `${titles.slice(0, -1).join(', ')} and ${titles.at(-1)}`)
const quoted = (items: clerk_item_analysis[]) => items.map((item) => `“${item.title}”`)

// The time checks the Clerk makes by itself. Each fires once per meeting.
//   halfway: half the planned time is gone and a critical point has not come up at all.
//   closing: five minutes left (a fifth of a short meeting) and points are still open: names them all.
//   overtime: the planned time is over and critical points are still open.
// "Still open, time left" fires this long before the planned end: 5 minutes, or a fifth of a
// short meeting (guideline §6.1). A tenant setting: ANIS_CLOSING_MINUTES, ANIS_CLOSING_FRACTION.
export type clerk_closing = { minutes: number; fraction: number }

export function clerk_closing_settings(env: Record<string, string | undefined> = process.env): clerk_closing {
  const minutes = Number(env.ANIS_CLOSING_MINUTES)
  const fraction = Number(env.ANIS_CLOSING_FRACTION)
  return {
    minutes: env.ANIS_CLOSING_MINUTES && Number.isFinite(minutes) && minutes > 0 && minutes <= 120 ? minutes : 5,
    fraction: env.ANIS_CLOSING_FRACTION && Number.isFinite(fraction) && fraction > 0 && fraction < 1 ? fraction : 0.2,
  }
}

export function clerk_due_alerts(
  brief: clerk_brief,
  analysis: clerk_analysis,
  elapsed: number | null,
  fired: Partial<Record<clerk_alert_kind, boolean>> = {},
  closing: clerk_closing = clerk_closing_settings(),
): clerk_alert[] {
  const planned = (brief.minutes || 0) * 60
  if (!planned || !analysis.items.length || elapsed == null) return []
  const due: clerk_alert[] = []
  const untouched_critical = analysis.items.filter((item) => item.critical && item.state === 'open')
  const closing_at = planned - Math.min(closing.minutes * 60, planned * closing.fraction)
  const minutes_left = Math.max(0, Math.round((planned - elapsed) / 60))

  if (!fired.halfway && elapsed >= planned / 2 && elapsed < closing_at && untouched_critical.length)
    due.push({
      kind: 'halfway',
      severity: 'warn',
      title: 'Halfway through',
      text: `${list(quoted(untouched_critical))} ${untouched_critical.length > 1 ? "haven't" : "hasn't"} come up yet.`,
      item_keys: untouched_critical.map((item) => item.key),
      goals: alert_goals(untouched_critical),
      minutes_left,
    })

  if (!fired.closing && elapsed >= closing_at && elapsed < planned && analysis.open.length) {
    // Every open goal is named (sprint: "flags every open goal before the end"), critical first.
    const critical = analysis.open.filter((item) => item.critical)
    const others = analysis.open.filter((item) => !item.critical)
    const open = [...critical, ...others]
    const left = Math.max(1, minutes_left)
    due.push({
      kind: 'closing',
      severity: critical.length ? 'alert' : 'warn',
      title: `${minutes_text(left)} left`,
      text: `Still open: ${list(quoted(open))}.${critical.length ? ` Marked critical: ${list(quoted(critical))}.` : ''}`,
      item_keys: open.map((item) => item.key),
      goals: alert_goals(open),
      minutes_left: left,
    })
  }

  if (!fired.overtime && elapsed >= planned && analysis.critical_open.length)
    due.push({
      kind: 'overtime',
      severity: 'alert',
      title: 'Planned time is over',
      text: `${list(quoted(analysis.critical_open))} ${analysis.critical_open.length > 1 ? 'are' : 'is'} critical and still open.`,
      item_keys: analysis.critical_open.map((item) => item.key),
      goals: alert_goals(analysis.critical_open),
      minutes_left: 0,
    })

  return due
}
