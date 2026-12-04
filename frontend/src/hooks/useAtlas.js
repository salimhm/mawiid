import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  EMPTY_BRIEF,
  analyze,
  answer,
  cleanBrief,
  dueNudges,
  loadBrief,
  loadMemory,
  saveBrief,
  saveMemory,
  wakeQuery,
} from '../lib/atlas'

const TRANSCRIPT_MAX = 2000
const FEED_MAX = 60
// After "Hey Atlas" alone, the next phrase from you is the question.
const WAKE_FOLLOW_MS = 8000
const NUDGE_CHECK_MS = 5000
const NUDGE_SHOW_MS = 20000
// The mark moves while phrases keep arriving.
const HEARING_MS = 4000

let feedCounter = 0
const feedId = () => `f${Date.now().toString(36)}${(feedCounter++).toString(36)}`

// Atlas for one meeting: follows the captions this person receives, compares them with
// their brief, nudges them when time runs short and answers their questions.
//   captions:  room.captions (turns of final segments, in this person's caption language)
//   timer:     room.timer (meeting clock from the backend; may be null before it starts)
//   listening: whether captions are switched on, so phrases reach this page at all
export function useAtlas({ roomCode, captions, timer, listening, initialBrief }) {
  const [brief, setBriefState] = useState(() => {
    const saved = roomCode ? loadBrief(roomCode) : null
    if (saved)
      return saved
    if (initialBrief?.items?.length) {
      const brief = cleanBrief(initialBrief)
      if (roomCode)
        saveBrief(roomCode, brief)
      return brief
    }
    return EMPTY_BRIEF
  })
  const [memory] = useState(() => (roomCode ? loadMemory(roomCode) : loadMemory('')))
  const [transcript, setTranscript] = useState(memory.transcript)
  const [manual, setManual] = useState(memory.manual)
  const [feed, setFeed] = useState(memory.feed || [])
  const [nudge, setNudge] = useState(null)
  const [unseen, setUnseen] = useState(false)
  const [openSignal, setOpenSignal] = useState(0)
  const [hearing, setHearing] = useState(false)
  const [thinking, setThinking] = useState(0)

  const firedRef = useRef(memory.fired)
  const seenRef = useRef(new Map(memory.transcript.map((segment) => [segment.id, segment.text])))
  const wakeUntilRef = useRef(0)
  const startedAtRef = useRef(null)
  const lastElapsedRef = useRef(memory.elapsed)
  const hearingTimer = useRef(null)
  // While the Atlas tab is on screen, a nudge goes in its conversation only, not in a card.
  const panelVisibleRef = useRef(false)

  // Meeting seconds: the backend clock when it runs, otherwise time since Atlas started.
  const getElapsed = useCallback(() => {
    const fromTimer = timer?.getSnapshot?.()
    if (typeof fromTimer === 'number')
      return fromTimer
    if (startedAtRef.current === null)
      startedAtRef.current = performance.now() - (lastElapsedRef.current || 0) * 1000
    return Math.floor((performance.now() - startedAtRef.current) / 1000)
  }, [timer])

  const setBrief = useCallback((next) => {
    setBriefState((prev) => {
      const value = cleanBrief(typeof next === 'function' ? next(prev) : next)
      if (roomCode)
        saveBrief(roomCode, value)
      return value
    })
  }, [roomCode])

  const analysis = useMemo(() => analyze(brief, transcript, manual, getElapsed()), [brief, transcript, manual, getElapsed])
  const analysisRef = useRef(analysis)
  analysisRef.current = analysis
  const transcriptRef = useRef(transcript)
  transcriptRef.current = transcript
  const briefRef = useRef(brief)
  briefRef.current = brief

  const pushFeed = useCallback((entries) => {
    setFeed((prev) => [...prev, ...entries].slice(-FEED_MAX))
  }, [])

  // source: 'typed' or 'voice'. The answer comes a moment later, like a reply.
  const ask = useCallback((question, source = 'typed') => {
    const text = String(question || '').trim()
    if (!text)
      return
    pushFeed([{ id: feedId(), kind: 'question', text, source, at: getElapsed() }])
    setThinking((n) => n + 1)
    setTimeout(() => {
      setThinking((n) => Math.max(0, n - 1))
      const reply = answer(text, {
        brief: briefRef.current,
        analysis: analysisRef.current,
        transcript: transcriptRef.current,
        elapsed: getElapsed(),
      })
      pushFeed([{
        id: feedId(),
        kind: 'answer',
        text: reply.text,
        itemIds: reply.items?.map((item) => item.id) || [],
        quotes: reply.quotes || [],
        action: reply.action || null,
        at: getElapsed(),
      }])
      setUnseen(true)
    }, 650)
  }, [getElapsed, pushFeed])

  // New phrases from the captions. A translation that arrives later replaces the phrase.
  useEffect(() => {
    const added = []
    const changed = new Map()
    for (const turn of captions || []) {
      for (const segment of turn.segments) {
        const text = String(segment.text || '').trim()
        if (!text || segment.final === false)
          continue
        const known = seenRef.current.get(segment.id)
        if (known === text)
          continue
        seenRef.current.set(segment.id, text)
        if (known !== undefined) {
          changed.set(segment.id, text)
          continue
        }
        const entry = { id: segment.id, speaker: segment.speaker || turn.speaker, speakerId: segment.speakerId || turn.speakerId, text, at: getElapsed() }
        // Only your own voice can call Atlas: others saying its name do not.
        if (entry.speaker === 'You') {
          const query = wakeQuery(text)
          if (query !== null) {
            entry.wake = true
            if (query.length >= 3) {
              ask(query, 'voice')
              setOpenSignal((n) => n + 1)
            } else {
              wakeUntilRef.current = Date.now() + WAKE_FOLLOW_MS
              setOpenSignal((n) => n + 1)
            }
          } else if (Date.now() < wakeUntilRef.current) {
            wakeUntilRef.current = 0
            entry.wake = true
            ask(text, 'voice')
          }
        }
        added.push(entry)
      }
    }
    if (!added.length && !changed.size)
      return
    setTranscript((prev) => {
      const updated = changed.size ? prev.map((entry) => (changed.has(entry.id) ? { ...entry, text: changed.get(entry.id) } : entry)) : prev
      return [...updated, ...added].slice(-TRANSCRIPT_MAX)
    })
    if (added.length) {
      setHearing(true)
      clearTimeout(hearingTimer.current)
      hearingTimer.current = setTimeout(() => setHearing(false), HEARING_MS)
    }
  }, [captions, getElapsed, ask])

  useEffect(() => () => clearTimeout(hearingTimer.current), [])

  // Time checks, every few seconds; nothing re-renders unless a nudge is due.
  useEffect(() => {
    const check = () => {
      const elapsed = getElapsed()
      lastElapsedRef.current = elapsed
      const due = dueNudges(briefRef.current, analysisRef.current, elapsed, firedRef.current)
      if (!due.length)
        return
      for (const entry of due)
        firedRef.current = { ...firedRef.current, [entry.kind]: true }
      // Several due at once (a late join): the latest one says it all.
      const latest = { ...due.at(-1), id: feedId(), kind: 'nudge', nudge: due.at(-1).kind, at: elapsed }
      pushFeed([latest])
      if (!panelVisibleRef.current) {
        setNudge(latest)
        setUnseen(true)
      }
    }
    check()
    const interval = setInterval(check, NUDGE_CHECK_MS)
    return () => clearInterval(interval)
  }, [getElapsed, pushFeed, brief.minutes, brief.items.length])

  useEffect(() => {
    if (!nudge)
      return
    const hide = setTimeout(() => setNudge(null), NUDGE_SHOW_MS)
    return () => clearTimeout(hide)
  }, [nudge])

  // What Atlas heard lasts as long as this tab, so a reload or the recap page still has it.
  const memoryRef = useRef(null)
  memoryRef.current = { transcript, manual, feed, fired: firedRef.current, elapsed: lastElapsedRef.current }
  const flush = useCallback(() => {
    if (!roomCode)
      return
    lastElapsedRef.current = getElapsed()
    saveMemory(roomCode, { ...memoryRef.current, fired: firedRef.current, elapsed: lastElapsedRef.current })
  }, [roomCode, getElapsed])
  useEffect(() => {
    const save = setTimeout(flush, 800)
    return () => clearTimeout(save)
  }, [transcript, manual, feed, flush])
  useEffect(() => {
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [flush])

  const markItem = useCallback((itemId, value) => {
    setManual((prev) => {
      const next = { ...prev }
      if (value)
        next[itemId] = value
      else
        delete next[itemId]
      return next
    })
  }, [])

  return {
    brief,
    setBrief,
    analysis,
    transcriptCount: transcript.length,
    listening,
    hearing,
    thinking: thinking > 0,
    feed,
    ask,
    markItem,
    nudge,
    dismissNudge: useCallback(() => setNudge(null), []),
    unseen,
    markSeen: useCallback(() => setUnseen(false), []),
    setPanelVisible: useCallback((visible) => {
      panelVisibleRef.current = visible
      if (visible)
        setNudge(null)
    }, []),
    openSignal,
    requestOpen: useCallback(() => setOpenSignal((n) => n + 1), []),
    getElapsed,
    flush,
  }
}
