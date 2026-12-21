// Anis: the meeting copilot. The analysis here runs in the browser on the live captions
// this person receives (already in their caption language), compared with the brief they
// wrote: a goal, a planned length and agenda points. It is the instant preview: the host's
// brief is also saved on the server, where the Clerk (apps/backend/agents/anis/clerk) follows the
// saved transcript with the same rules.
//
//   brief      = { goal, minutes, items: [{ id, title, hints, critical }] }
//   segment    = { id, speaker, speakerId, text, at }   (at: meeting second it was heard)
//   hints      = the cues the person typed, separated by commas
//   item state = 'covered' (a phrase has a cue), 'touched' (a phrase shares three words with the
//                title), 'open' (neither)

export const ANIS_DURATIONS = [15, 30, 45, 60, 90]
export const ANIS_MAX_ITEMS = 12
export const EMPTY_BRIEF = { goal: '', minutes: 30, items: [] }

// Without a cue, a phrase must share this many content words with the title to touch a point.
const TOUCHED_WORDS = 3
// A point still open this long before the planned end gets a card (same as the server Clerk).
const WARN_S = 420
// "Now discussing": the point most talked about in this recent window.
const CURRENT_WINDOW_S = 120

const STOPWORDS = new Set(`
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
`.split(/\s+/).filter(Boolean))

let idCounter = 0
export const newItemId = () => `p${Date.now().toString(36)}${(idCounter++).toString(36)}`

// Lowercase, no accents, no punctuation; Arabic letters are kept (only their short vowel
// marks go, like accents).
export function normalize(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[̀-ًͯ-ٰٟ]/g, '')
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

// A light stem, so "budgets", "budgeting" and "budget" meet.
function stem(word) {
  if (word.length <= 4 || /[؀-ۿ]/.test(word))
    return word.replace(/^ال(?=.{3,})/, '')
  return word.replace(/(ations?|ements?|ments?|ings?|ies|es|ed|ly|s)$/, '') || word
}

export function contentWords(text) {
  return normalize(text)
    .split(' ')
    .filter((word) => word && (word.length > 2 || /\d/.test(word)) && !STOPWORDS.has(word))
    .map(stem)
}

const sameWord = (a, b) =>
  a === b || (a.length >= 3 && b.length >= 3 && (a.startsWith(b) || b.startsWith(a)) && Math.abs(a.length - b.length) <= (Math.min(a.length, b.length) >= 4 ? 3 : 2))

// \b only knows Latin letters; this word boundary also works for Arabic.
const words = (source, flags = 'u') => new RegExp(`(?<![\\p{L}\\p{N}])(?:${source})(?![\\p{L}\\p{N}])`, flags)

// The words that stand for an agenda point: those of its title, and the hints written for
// it (other words people may use for it).
export function itemKeywords(item) {
  return [...new Set([...titleWords(item), ...hintWords(item)])]
}
const titleWords = (item) => [...new Set(contentWords(item.title))]
const hintWords = (item) => [...new Set(itemCues(item).flatMap(contentWords))]

// A phrase or a cue as whole words, so "bridge" is not found in "bridges". Arabic words match
// with or without their article.
const wholeWords = (text) => normalize(text).split(' ').map((word) => word.replace(/^ال(?=.{3,})/, '')).join(' ')

// The cues typed for a point: "bridge, 75", "20 novembre". One is enough to cover it.
export function itemCues(item) {
  return [...new Set(String(item.hints || '').split(CUE_SEPARATOR).map(wholeWords).filter(Boolean))]
}
const CUE_SEPARATOR = /[,،;\n]/

export const ANIS_HINTS_MAX = 160

// Adds a cue to a point's cues; the same text back when it has it already or there is no room.
export function addCue(hints, cue) {
  if (itemCues({ hints }).includes(wholeWords(cue)))
    return hints
  const next = [String(hints || '').trim().replace(/[,،;\s]+$/, ''), cue].filter(Boolean).join(', ')
  return next.length > ANIS_HINTS_MAX ? hints : next
}

// The cue, as typed, that a phrase contains; null without one.
export function heardCue(hints, text) {
  const phrase = ` ${wholeWords(text)} `
  return String(hints || '').split(CUE_SEPARATOR).map((cue) => cue.trim()).find((cue) => wholeWords(cue) && phrase.includes(` ${wholeWords(cue)} `)) ?? null
}

function matchCount(keywords, phraseWords) {
  return keywords.filter((keyword) => phraseWords.some((word) => sameWord(keyword, word))).length
}

// Which point a question is about (not coverage): a long title needs two of its words, so one
// common word ("date", "app") is not taken for the topic. A cue word is enough.
function needed(keywords) {
  return keywords.length >= 3 ? 2 : 1
}

function isAbout(item, phraseWords) {
  const title = titleWords(item)
  return matchCount(hintWords(item), phraseWords) > 0 || (title.length > 0 && matchCount(title, phraseWords) >= needed(title))
}

// "Anis" and "أنيس" (wakeQuery turns أ into ا first, so انيس covers both spellings).
const NAME = '(?:anis|aniss|anise|inis|iniss|انيس|أنيس|أنیس|anice|anissh|niss|nise|nissh|nissh|نيس|نيسس|نيسه|نيسهس)';
const CALL = '(?:hey|hi|hello|ok|okay|salut|ya|يا)'
const CALLED = words(`${CALL}\\s+${NAME}`, 'iu')
const LEADING = new RegExp(`^${NAME}(?![\\p{L}\\p{N}])`, 'iu')

// "Hey Anis, did we cover the budget?" → "did we cover the budget?". Not a call → null.
// The name alone counts only at the start: "a sweet with anis in it" is not a call.
export function wakeQuery(text) {
  const plain = String(text || '').replace(/[أإآ]/g, 'ا').trim()
  const called = plain.match(CALLED)
  const end = called ? called.index + called[0].length : LEADING.test(plain) ? plain.match(LEADING)[0].length : -1
  if (end < 0)
    return null
  return plain.slice(end).replace(/^[\s,.:!?،-]+/u, '').trim()
}

const quoteOf = (text, keywords) => {
  const clean = String(text).replace(/\s+/g, ' ').trim()
  if (clean.length <= 140)
    return clean
  const words = clean.split(' ')
  const index = Math.max(0, words.findIndex((word) => keywords.some((keyword) => sameWord(keyword, stem(normalize(word))))))
  const start = Math.max(0, index - 8)
  const piece = words.slice(start, start + 22).join(' ')
  return `${start > 0 ? '…' : ''}${piece}${start + 22 < words.length ? '…' : ''}`
}

// Compares the transcript with the brief. Cheap enough to run on every new phrase.
export function analyze(brief, transcript, manual = {}, now = 0) {
  const items = (brief?.items || []).map((item) => {
    const keywords = itemKeywords(item)
    const cues = itemCues(item)
    const title = titleWords(item)
    const hits = []
    const cued = []
    for (const segment of transcript) {
      if (segment.wake)
        continue
      const phrase = ` ${wholeWords(segment.text)} `
      const cue = cues.some((value) => phrase.includes(` ${value} `))
      if (cue)
        cued.push(segment)
      if (cue || matchCount(title, contentWords(segment.text)) >= TOUCHED_WORDS)
        hits.push(segment)
    }
    const speakers = new Set(hits.map((hit) => hit.speakerId))
    let state = cued.length ? 'covered' : hits.length ? 'touched' : 'open'
    if (manual[item.id] === 'done')
      state = 'covered'
    if (manual[item.id] === 'open')
      state = 'open'
    const recent = hits.filter((hit) => now - hit.at <= CURRENT_WINDOW_S).length
    return {
      ...item,
      keywords,
      state,
      manual: manual[item.id] || null,
      hits: hits.length,
      speakers: [...speakers].length,
      firstAt: hits[0]?.at ?? null,
      lastAt: hits.at(-1)?.at ?? null,
      recent,
      cue: cued.length ? heardCue(item.hints, cued[0].text) : null,
      // What covered it, when something did.
      quotes: (cued.length ? cued : hits).slice(-3).map((hit) => ({ id: hit.id, speaker: hit.speaker, at: hit.at, text: quoteOf(hit.text, keywords) })),
    }
  })

  // The point heard most recently, among those heard in the last two minutes.
  const current = items.filter((item) => item.recent > 0).sort((a, b) => b.lastAt - a.lastAt || b.recent - a.recent)[0] || null
  const covered = items.filter((item) => item.state === 'covered')
  const open = items.filter((item) => item.state !== 'covered')
  const criticalOpen = open.filter((item) => item.critical)
  return { items, current, covered, open, criticalOpen, progress: items.length ? covered.length / items.length : 0 }
}

const STATE_RANK = { open: 0, touched: 1, covered: 2 }

// What covered each point according to the server (GET /anis/brief, evidence): the cue and the
// phrase, for points this page did not hear itself.
export function withEvidence(analysis, evidence) {
  if (!evidence?.length)
    return analysis
  const byItem = new Map(evidence.map((entry) => [entry.item_key, entry]))
  return {
    ...analysis,
    items: analysis.items.map((item) => {
      const found = item.state === 'covered' && !item.cue ? byItem.get(item.id) : null
      return found ? { ...item, cue: found.cue, evidence: found.text } : item
    }),
  }
}

// The server Clerk follows the whole saved transcript, so it can know a point was covered
// while this page heard nothing (captions off, joined late). A point shows the further of
// the two states; a manual mark here still wins. serverStates = { [itemId]: { state, hits } }
export function withServerStates(analysis, serverStates, manual = {}) {
  if (!serverStates || !Object.keys(serverStates).length)
    return analysis
  const items = analysis.items.map((item) => {
    const server = serverStates[item.id]
    if (!server || manual[item.id] || (STATE_RANK[server.state] ?? 0) <= (STATE_RANK[item.state] ?? 0))
      return item
    return { ...item, state: server.state, hits: Math.max(item.hits, server.hits || 0), fromServer: true }
  })
  const covered = items.filter((item) => item.state === 'covered')
  const open = items.filter((item) => item.state !== 'covered')
  return {
    ...analysis,
    items,
    covered,
    open,
    criticalOpen: open.filter((item) => item.critical),
    progress: items.length ? covered.length / items.length : 0,
  }
}

// A server Clerk alert (mawiid.anis.v1, or GET /anis/brief) in the shape of a local nudge.
export function nudgeFromServer(alert) {
  return {
    kind: alert.kind,
    tone: alert.severity === 'alert' ? 'alert' : 'warn',
    title: alert.title,
    text: alert.text,
    items: alert.item_keys || [],
    fromServer: true,
  }
}

// The codes Anis Voice can give as a reason, in words.
const REASON_TEXT = {
  model_unavailable: "I can't write an answer right now. Ask again in a moment.",
  citation: "Nothing said in this meeting backs an answer to that, so I won't guess.",
  schema: "I couldn't write a proper answer. Ask again in a moment.",
  needs_azimuth: 'That needs company data, and I only know this meeting. It is a question for Azimuth.',
}

// The model is down or too slow: the server still sends the coverage it tracks by rules.
function coverageText(result) {
  const open = (result.uncovered || []).map((entry) => entry.title).filter(Boolean)
  const covered = (result.covered || []).length
  if (!open.length && !covered)
    return REASON_TEXT.model_unavailable
  const state = open.length
    ? `Not covered yet: ${open.join(', ')}.${covered ? ` Covered: ${covered} of ${covered + open.length}.` : ''}`
    : 'All agenda points are covered.'
  return `I can't write an answer right now, but here is the agenda. ${state}`
}

// Anis Voice's answer (anis.answer, or GET /anis/ask) as a feed entry. Cited phrases this page
// heard become quotes; points it names become item links. Without an answer, the reasons.
export function answerFromServer(result, transcript = []) {
  const heard = new Map(transcript.map((segment) => [segment.id, segment]))
  const quotes = (result.span_ids || [])
    .map((id) => heard.get(id))
    .filter(Boolean)
    .slice(-3)
    .map((segment) => ({ id: segment.id, speaker: segment.speaker, at: segment.at, text: quoteOf(segment.text, []) }))
  const notSure = (result.not_sure || []).filter((entry) => entry.reason).map(({ point, reason }) => {
    if (reason === 'model_unavailable')
      return coverageText(result)
    if (reason === 'citation' && point && point !== 'the answer')
      return `nothing said in this meeting backs “${point}”.`
    return REASON_TEXT[reason] || reason
  })
  return {
    text: result.answer || notSure[0] || "I'm not sure, and I won't guess.",
    itemIds: [...(result.covered || []), ...(result.uncovered || [])].map((entry) => entry.goal_id),
    quotes,
    notSure: result.answer ? notSure : notSure.slice(1),
    fromServer: true,
  }
}

export function formatClock(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0))
  const pad = (n) => String(n).padStart(2, '0')
  return s >= 3600 ? `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}` : `${pad(Math.floor(s / 60))}:${pad(s % 60)}`
}

const minutesText = (minutes) => `${minutes} minute${minutes === 1 ? '' : 's'}`

const list = (titles) =>
  titles.length <= 1 ? titles.join('') : `${titles.slice(0, -1).join(', ')} and ${titles.at(-1)}`

// What is left, most important first; used by nudges, answers and the leave check.
export function missingSummary(analysis) {
  const critical = analysis.open.filter((item) => item.critical)
  const others = analysis.open.filter((item) => !item.critical)
  return { critical, others }
}

// The one time check Anis makes by itself (same as the server Clerk): a card for each point
// still open 7 minutes before the planned end or later, critical first, once per point
// (fired['goal_open:<item id>']). A touched point is not open.
export const nudgeKey = (itemId) => `goal_open:${itemId}`
export function dueNudges(brief, analysis, elapsed, fired = {}) {
  const planned = (brief?.minutes || 0) * 60
  if (!planned || elapsed == null || elapsed < planned - WARN_S)
    return []
  const left = planned - elapsed
  const title = left > 0 ? `${minutesText(Math.max(1, Math.round(left / 60)))} left` : 'Planned time is over'
  return analysis.items
    .filter((item) => item.state === 'open' && !fired[nudgeKey(item.id)])
    .sort((a, b) => Number(b.critical) - Number(a.critical))
    .map((item) => ({
      kind: 'goal_open',
      tone: item.critical ? 'alert' : 'warn',
      title,
      text: `“${item.title}” is still open.${item.critical ? ' It is marked critical.' : ''}`,
      items: [item.id],
    }))
}

const INTENTS = [
  ['gaps', words('forg[eo]t\\p{L}*|miss\\p{L}*|left|remain\\p{L}*|haven ?t|not (?:yet|covered)|uncovered|still|pending|skip\\p{L}*|oubli\\p{L}*|reste\\p{L}*|manqu\\p{L}*|نسي\\p{L}*|نسيت|بقي|باقي|شنو بقا')],
  ['time', words('time|minutes?|late|long|over ?time|schedule|pace|clock|temps|retard|وقت|الوقت')],
  ['current', words('now|current\\p{L}*|right now|at the moment|maintenant|en ce moment|دابا|الان')],
  ['covered', words('covered|done|recap|summar\\p{L}*|so far|progress|status|resume|bilan|ملخص')],
  ['help', /^(help|what can you do|aide)$/u],
]

const ABOUT = words('(?:about|regarding|concernant|sur|عن)\\s+(.+)$')

// Answers a question from the brief and what was heard. Returns
//   { text, items?: [analysed item], quotes?: [{ speaker, at, text }] }
export function answer(question, { brief, analysis, transcript, elapsed }) {
  const q = normalize(question)
  const hasAgenda = analysis.items.length > 0
  const intent = INTENTS.find(([, pattern]) => pattern.test(q))?.[0]

  // A topic named in the question ("did we talk about the budget?") wins over the generic
  // reading of words like "did".
  const aboutMatch = q.match(ABOUT)
  const topicWords = contentWords(aboutMatch ? aboutMatch[1] : '')
  if (topicWords.length && intent !== 'time') {
    const item = analysis.items.find((entry) => isAbout(entry, topicWords) || matchCount(entry.keywords, topicWords) >= Math.min(2, topicWords.length))
    if (item)
      return describeItem(item)
    const quotes = transcript
      .filter((segment) => !segment.wake && matchCount(topicWords, contentWords(segment.text)) >= Math.min(2, topicWords.length))
      .slice(-3)
      .map((segment) => ({ speaker: segment.speaker, at: segment.at, text: quoteOf(segment.text, topicWords) }))
    return quotes.length
      ? { text: `It came up ${quotes.length === 1 ? 'once' : 'a few times'}, though it's not on your agenda:`, quotes }
      : { text: `I haven't heard anything about “${aboutMatch[1]}” yet.` }
  }

  if (!hasAgenda && intent !== 'time' && intent !== 'help')
    return {
      text: transcript.length
        ? `You haven't given me an agenda, so I can't tell what's missing. I've heard ${transcript.length} phrase${transcript.length === 1 ? '' : 's'} so far. Add your points and I'll check them against everything said since the start.`
        : "You haven't given me an agenda yet. Add the points you want to cover and I'll follow them live.",
      action: 'brief',
    }

  switch (intent) {
    case 'gaps': {
      const { critical, others } = missingSummary(analysis)
      if (!critical.length && !others.length)
        return { text: "Nothing's missing. Every point on your agenda has been discussed. 🎯", items: analysis.items }
      const touched = analysis.open.filter((item) => item.state === 'touched')
      let text = critical.length
        ? `Yes, ${critical.length === 1 ? 'one critical point is' : `${critical.length} critical points are`} still open${others.length ? `, plus ${others.length} other${others.length > 1 ? 's' : ''}` : ''}.`
        : `${others.length === 1 ? 'One point is' : `${others.length} points are`} still open, none of them critical.`
      if (touched.length)
        text += ` ${list(touched.map((item) => `“${item.title}”`))} ${touched.length > 1 ? 'were' : 'was'} only mentioned in passing.`
      return { text, items: [...critical, ...others] }
    }
    case 'time':
      return timeAnswer(brief, analysis, elapsed)
    case 'current':
      return analysis.current
        ? { text: `You're on “${analysis.current.title}”. ${analysis.current.recent} recent phrase${analysis.current.recent > 1 ? 's' : ''} about it.`, items: [analysis.current], quotes: analysis.current.quotes.slice(-1) }
        : { text: "The last couple of minutes don't match any agenda point. You may be off script, or between topics." }
    case 'covered':
      return analysis.covered.length
        ? { text: `${analysis.covered.length} of ${analysis.items.length} points covered.`, items: analysis.items }
        : { text: "Nothing on the agenda has been fully discussed yet.", items: analysis.items }
    case 'help':
      return { text: 'Ask me what you forgot, what was covered, what is being discussed now, how the time looks, or whether something came up: “did we talk about pricing?”.' }
    default: {
      // A bare topic ("budget?") is a question about that topic.
      const words = contentWords(question)
      const item = words.length ? analysis.items.find((entry) => matchCount(entry.keywords, words) >= 1) : null
      if (item)
        return describeItem(item)
      return answer('did I forget anything', { brief, analysis, transcript, elapsed })
    }
  }
}

function describeItem(item) {
  const text = {
    covered: `“${item.title}” is covered${item.manual === 'done' ? ' (you marked it done)' : `: ${item.hits} phrase${item.hits > 1 ? 's' : ''} from ${item.speakers} ${item.speakers > 1 ? 'people' : 'person'}`}.`,
    touched: `“${item.title}” came up briefly but wasn't really discussed.`,
    open: `“${item.title}” hasn't come up yet.${item.critical ? ' It is marked critical.' : ''}`,
  }[item.state]
  return { text, items: [item], quotes: item.quotes }
}

function timeAnswer(brief, analysis, elapsed) {
  if (elapsed == null)
    return { text: "The meeting clock hasn't started yet." }
  const planned = (brief?.minutes || 0) * 60
  if (!planned)
    return { text: `${formatClock(elapsed)} so far. Give me a planned length and I'll tell you if you're on pace.` }
  const left = planned - elapsed
  const share = elapsed / planned
  const done = analysis.items.length ? analysis.covered.length / analysis.items.length : null
  let pace = ''
  if (done !== null && share > 0.1)
    pace = done + 0.15 >= share ? " You're on pace." : done + 0.4 < share ? " You're well behind the agenda." : " You're a little behind the agenda."
  return {
    text: left >= 0
      ? `${formatClock(elapsed)} of ${brief.minutes} minutes, ${formatClock(left)} left. ${analysis.items.length ? `${analysis.covered.length} of ${analysis.items.length} points covered.` : ''}${pace}`
      : `You're ${Math.round(-left / 60)} min over the planned ${brief.minutes}. ${analysis.criticalOpen.length ? `${analysis.criticalOpen.length} critical point${analysis.criticalOpen.length > 1 ? 's' : ''} still open.` : ''}`,
    items: analysis.items.length ? analysis.items : undefined,
  }
}

// Plain text recap, for the clipboard.
export function recapText(brief, analysis, elapsed) {
  const mark = { covered: '✓', touched: '~', open: '✗' }
  const lines = ['Meeting recap by Anis']
  if (brief?.goal)
    lines.push(`Goal: ${brief.goal}`)
  if (elapsed != null)
    lines.push(`Length: ${formatClock(elapsed)}${brief?.minutes ? ` (planned ${brief.minutes} min)` : ''}`)
  if (analysis.items.length) {
    lines.push('', `Agenda: ${analysis.covered.length} of ${analysis.items.length} covered`)
    for (const item of analysis.items) {
      lines.push(`${mark[item.state]} ${item.title}${item.critical ? ' (critical)' : ''}`)
      const quote = item.quotes.at(-1)
      if (quote)
        lines.push(`    ${quote.speaker}, ${formatClock(quote.at)}: “${quote.text}”`)
    }
  }
  return lines.join('\n')
}

// Storage: the brief stays on this device (localStorage); what Anis heard lasts for this
// tab only (sessionStorage), so a reload keeps it and closing the tab forgets it.
const briefKey = (roomCode) => `mawiid.anis.brief.${roomCode}`
const memoryKey = (roomCode) => `mawiid.anis.memory.${roomCode}`

function read(storage, key) {
  try {
    return JSON.parse(storage.getItem(key) || 'null')
  } catch {
    return null
  }
}

function write(storage, key, value) {
  try {
    storage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage full or blocked: Anis keeps working for this page only.
  }
}

export function cleanBrief(brief) {
  const minutes = Number(brief?.minutes)
  return {
    goal: String(brief?.goal || '').slice(0, 200),
    minutes: Number.isFinite(minutes) && minutes > 0 ? Math.min(600, Math.round(minutes)) : 30,
    items: (Array.isArray(brief?.items) ? brief.items : [])
      .filter((item) => String(item?.title || '').trim())
      .slice(0, ANIS_MAX_ITEMS)
      .map((item) => ({
        id: String(item.id || newItemId()),
        title: String(item.title).trim().slice(0, 80),
        hints: String(item.hints || '').slice(0, 160),
        critical: Boolean(item.critical),
      })),
  }
}

// The brief as the backend stores it (PUT /anis/brief, GET /anis/brief). Item ids become
// room_agenda_item_key, so the server Clerk keeps each point's state across edits.
export function briefToServer(roomCode, brief) {
  const clean = cleanBrief(brief)
  return {
    room_uid: roomCode,
    room_brief_goal: clean.goal,
    room_brief_minutes: clean.minutes,
    items: clean.items.map((item) => ({
      room_agenda_item_key: item.id.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || newItemId(),
      room_agenda_item_title: item.title,
      room_agenda_item_hints: item.hints,
      room_agenda_item_critical: item.critical,
    })),
  }
}

export function briefFromServer(data) {
  if (!data)
    return null
  return cleanBrief({
    goal: data.room_brief_goal,
    minutes: data.room_brief_minutes,
    items: (data.items || []).map((item) => ({
      id: item.room_agenda_item_key,
      title: item.room_agenda_item_title,
      hints: item.room_agenda_item_hints,
      critical: item.room_agenda_item_critical,
    })),
  })
}

// Briefs saved before the rename (Atlas → Anis) are still found under their old key.
const legacyBriefKey = (roomCode) => `mawiid.atlas.brief.${roomCode}`

export const loadBrief = (roomCode) => {
  const saved = read(localStorage, briefKey(roomCode)) || read(localStorage, legacyBriefKey(roomCode))
  return saved ? cleanBrief(saved) : null
}
export const saveBrief = (roomCode, brief) => write(localStorage, briefKey(roomCode), cleanBrief(brief))

export const loadMemory = (roomCode) => {
  const saved = read(sessionStorage, memoryKey(roomCode))
  return {
    transcript: Array.isArray(saved?.transcript) ? saved.transcript : [],
    manual: saved?.manual && typeof saved.manual === 'object' ? saved.manual : {},
    feed: Array.isArray(saved?.feed) ? saved.feed : [],
    fired: saved?.fired && typeof saved.fired === 'object' ? saved.fired : {},
    elapsed: typeof saved?.elapsed === 'number' ? saved.elapsed : null,
  }
}
export const saveMemory = (roomCode, memory) => write(sessionStorage, memoryKey(roomCode), memory)
