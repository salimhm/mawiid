import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../services/api'
import { logger } from '../services/notifications'
import { azimuthWakeQuery } from '../lib/azimuth'
import { TALK_MAX_MS, TALK_MIC_TAIL_MS, TALK_MIN_MS, talkOutcome } from '../lib/pushToTalk'
import {
  EMPTY_BRIEF,
  analyze,
  answer,
  answerFromServer,
  briefFromServer,
  briefToServer,
  cleanBrief,
  dueNudges,
  loadBrief,
  loadMemory,
  nudgeKey,
  nudgeFromServer,
  saveBrief,
  saveMemory,
  wakeQuery,
  withEvidence,
  withServerStates,
} from '../lib/anis'

const TRANSCRIPT_MAX = 2000
const FEED_MAX = 60
// After "Hey Anis" alone, the next phrase from you is the question.
const WAKE_FOLLOW_MS = 8000
const NUDGE_CHECK_MS = 5000
const NUDGE_SHOW_MS = 20000
// The mark moves while phrases keep arriving.
const HEARING_MS = 4000
// The host's edits reach the server after a short pause in typing.
const BRIEF_SAVE_MS = 800
// Anis Voice answers within 8 s (not_sure past that); past this, the page reads the answer once
// more, then answers from what it heard.
const SERVER_ANSWER_MS = 10000
// How long the caption worker may take to join before voice capture is called unavailable.
const CAPTURE_WAIT_MS = 15000

// Point states from GET /anis/brief (room_agenda_item_*) or an anis.items event (key, state, hits).
const statesFromServer = (items) =>
  Object.fromEntries((items || []).map((item) => [item.room_agenda_item_key ?? item.key, {
    state: item.room_agenda_item_state ?? item.state,
    hits: item.room_agenda_item_hits ?? item.hits ?? 0,
  }]))

let feedCounter = 0
const feedId = () => `f${Date.now().toString(36)}${(feedCounter++).toString(36)}`

// Anis for one meeting: follows the captions this person receives, compares them with
// their brief, nudges them when time runs short and answers their questions.
//   captions:  room.captions (turns of final segments, in this person's caption language)
//   timer:     room.timer (meeting clock from the backend; may be null before it starts)
//   listening: whether captions are switched on, so phrases reach this page at all
//   isHost:    the host's brief is the meeting's (PUT /anis/brief, members can read it); anyone
//              else's is their private agenda (PUT /anis/brief/private, only they can read it).
//              Both are followed by the server Clerk; this page's analysis is an instant preview.
//   subscribeAnis: room.subscribeAnis, the server Clerk's alerts and point states: the host's
//              brief for the host, each person's private agenda for that person
//   micOn, onMicToggle, onEnableListening: push-to-talk turns on what it needs
//   captureUp: the caption worker is in the room (null while not connected)
export function useAnis({ roomCode, captions, timer, listening, initialBrief, isHost = false, subscribeAnis, micOn = false, onMicToggle, onEnableListening, captureUp = null }) {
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
  // While the Anis tab is on screen, a nudge goes in its conversation only, not in a card.
  const panelVisibleRef = useRef(false)

  // Meeting seconds: the backend clock when it runs, otherwise time since Anis started.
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

  // The server copy wins when there is one (another device may have written it); otherwise the
  // brief written here is sent up. Then every edit is saved after a pause. A failed save keeps
  // the brief on this device; the next edit tries again. The host saves the meeting's brief,
  // everyone else their private agenda.
  const [briefSynced, setBriefSynced] = useState(false)
  const [serverStates, setServerStates] = useState({})
  const [evidence, setEvidence] = useState([])
  const lastSentRef = useRef(null)
  useEffect(() => {
    if (!roomCode)
      return
    let cancelled = false
    setBriefSynced(false)
    lastSentRef.current = null
    ;(isHost ? api.getAnisBrief : api.getAnisPrivateBrief)(roomCode)
      .then((data) => {
        if (cancelled)
          return
        const server = briefFromServer(data)
        setServerStates(statesFromServer(data?.items))
        setEvidence(data?.evidence || [])
        // Alerts already sent count as fired here too, so this page does not repeat them.
        for (const alert of data?.alerts || [])
          firedRef.current = { ...firedRef.current, [nudgeKey(alert.item_keys?.[0])]: true }
        if (server && (server.items.length || server.goal)) {
          lastSentRef.current = JSON.stringify(briefToServer(roomCode, server))
          setBriefState(server)
          saveBrief(roomCode, server)
        }
      })
      .catch((error) => logger.warn('Anis', `Could not load the brief: ${error.code || error}`))
      .finally(() => {
        if (!cancelled)
          setBriefSynced(true)
      })
    return () => {
      cancelled = true
    }
  }, [isHost, roomCode])
  useEffect(() => {
    if (!roomCode || !briefSynced)
      return
    const body = briefToServer(roomCode, brief)
    const key = JSON.stringify(body)
    if (key === lastSentRef.current)
      return
    // Nothing written yet and nothing on the server: no empty brief to save.
    if (lastSentRef.current === null && !body.items.length && !body.room_brief_goal)
      return
    const save = setTimeout(() => {
      ;(isHost ? api.saveAnisBrief : api.saveAnisPrivateBrief)(body)
        .then(() => {
          lastSentRef.current = key
        })
        .catch((error) => logger.warn('Anis', `Could not save the brief: ${error.code || error}`))
    }, BRIEF_SAVE_MS)
    return () => clearTimeout(save)
  }, [isHost, roomCode, brief, briefSynced])

  // A point the server just saw covered: read which phrase and cue did it.
  const coveredKeys = Object.keys(serverStates).filter((key) => serverStates[key].state === 'covered').sort().join(',')
  useEffect(() => {
    if (!roomCode || !coveredKeys)
      return
    let cancelled = false
    ;(isHost ? api.getAnisBrief : api.getAnisPrivateBrief)(roomCode)
      .then((data) => {
        if (!cancelled)
          setEvidence(data?.evidence || [])
      })
      .catch((error) => logger.warn('Anis', `Could not load what covered the points: ${error.code || error}`))
    return () => {
      cancelled = true
    }
  }, [isHost, roomCode, coveredKeys])

  const analysis = useMemo(
    () => withEvidence(withServerStates(analyze(brief, transcript, manual, getElapsed()), serverStates, manual), evidence),
    [brief, transcript, manual, getElapsed, serverStates, evidence],
  )
  const analysisRef = useRef(analysis)
  analysisRef.current = analysis
  const transcriptRef = useRef(transcript)
  transcriptRef.current = transcript
  const briefRef = useRef(brief)
  briefRef.current = brief

  const pushFeed = useCallback((entries) => {
    setFeed((prev) => [...prev, ...entries].slice(-FEED_MAX))
  }, [])

  // Every card goes in the conversation; the floating one shows a critical point first, and a
  // lesser one does not take its place.
  const showNudges = useCallback((entries) => {
    pushFeed(entries)
    if (panelVisibleRef.current)
      return
    const first = entries.find((entry) => entry.tone === 'alert') || entries[0]
    setNudge((shown) => (shown?.tone === 'alert' && first.tone !== 'alert' ? shown : first))
    setUnseen(true)
  }, [pushFeed])

  // The answer from what this page heard (no server, or the server did not answer in time).
  const answerLocally = useCallback((text) => {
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
  }, [getElapsed, pushFeed])

  // Questions waiting for Anis Voice: anis_question_uid -> { text, timer }.
  const pendingRef = useRef(new Map())
  const showServerAnswer = useCallback((result) => {
    const pending = pendingRef.current.get(result.anis_question_uid)
    if (!pending)
      return
    clearTimeout(pending.timer)
    pendingRef.current.delete(result.anis_question_uid)
    setThinking((n) => Math.max(0, n - 1))
    pushFeed([{ id: feedId(), kind: 'answer', ...answerFromServer(result, transcriptRef.current), at: getElapsed() }])
    setUnseen(true)
  }, [getElapsed, pushFeed])
  useEffect(() => () => pendingRef.current.forEach((pending) => clearTimeout(pending.timer)), [])

  // source: 'typed' or 'voice'. Anis Voice answers from the whole saved meeting; when it is
  // not running (503) or does not answer in time, the page answers from what it heard.
  // segmentIds: the phrases a spoken question was said in.
  const ask = useCallback((question, source = 'typed', segmentIds = []) => {
    const text = String(question || '').trim().slice(0, 500)
    if (!text)
      return
    pushFeed([{ id: feedId(), kind: 'question', text, source, at: getElapsed() }])
    setThinking((n) => n + 1)
    const fallback = () => {
      setThinking((n) => Math.max(0, n - 1))
      answerLocally(text)
    }
    if (!roomCode) {
      setTimeout(fallback, 650)
      return
    }
    api.askAnis(roomCode, text, segmentIds)
      .then((asked) => {
        const uid = asked.anis_question_uid
        const timer = setTimeout(async () => {
          if (!pendingRef.current.has(uid))
            return
          try {
            const latest = await api.getAnisAnswer(roomCode, uid)
            if (latest.status !== 'pending' && latest.answer) {
              showServerAnswer({ anis_question_uid: uid, ...latest.answer })
              return
            }
          } catch {
            // Fall through to the page's own answer.
          }
          if (pendingRef.current.delete(uid))
            fallback()
        }, SERVER_ANSWER_MS)
        pendingRef.current.set(uid, { text, timer })
      })
      .catch((error) => {
        if (error?.code !== 'agents-unavailable')
          logger.warn('Anis', `Question not sent: ${error?.code || error}`)
        setTimeout(fallback, 650)
      })
  }, [getElapsed, pushFeed, roomCode, answerLocally, showServerAnswer])

  // Push-to-talk: 'off', 'hold' (the button is down) or 'wait' (the last words are on their way).
  const [talk, setTalk] = useState('off')
  const [talkError, setTalkError] = useState('')
  const talkRef = useRef(null)
  const micRef = useRef(micOn)
  micRef.current = micOn
  // A microphone opened for the question closes again, even when it was still opening as the
  // button was let go. Until this time only, so it never closes one opened by hand later.
  const [closeMicUntil, setCloseMicUntil] = useState(0)
  useEffect(() => {
    if (!closeMicUntil || !micOn)
      return
    setCloseMicUntil(0)
    if (Date.now() < closeMicUntil)
      onMicToggle?.()
  }, [closeMicUntil, micOn, onMicToggle])
  const closeMic = useCallback((current) => {
    if (!current?.openedMic)
      return
    current.openedMic = false
    setCloseMicUntil(Date.now() + 5000)
  }, [])
  const endTalk = useCallback((error = '') => {
    closeMic(talkRef.current)
    talkRef.current = null
    setTalk('off')
    setTalkError(error)
  }, [closeMic])
  const startTalk = useCallback(() => {
    if (talkRef.current)
      return
    // Pressed again before the microphone had closed: it is still ours to close.
    const openedMic = !micRef.current || closeMicUntil > Date.now()
    setCloseMicUntil(0)
    talkRef.current = { startedAt: Date.now(), releasedAt: null, lastAt: 0, phrases: [], openedMic }
    wakeUntilRef.current = 0
    setTalkError('')
    setTalk('hold')
    if (!micRef.current)
      onMicToggle?.()
    if (!listening)
      onEnableListening?.()
  }, [closeMicUntil, listening, onMicToggle, onEnableListening])
  const stopTalk = useCallback(() => {
    const current = talkRef.current
    if (!current || current.releasedAt !== null)
      return
    if (Date.now() - current.startedAt < TALK_MIN_MS) {
      endTalk('Hold the button while you talk.')
      return
    }
    current.releasedAt = Date.now()
    setTalk('wait')
  }, [endTalk])
  useEffect(() => {
    if (talk === 'off')
      return
    const check = setInterval(() => {
      const current = talkRef.current
      if (!current)
        return
      if (current.releasedAt === null) {
        if (Date.now() - current.startedAt >= TALK_MAX_MS)
          stopTalk()
        return
      }
      // Not a moment longer than it takes to hear that the question ended.
      if (Date.now() - current.releasedAt >= TALK_MIC_TAIL_MS)
        closeMic(current)
      const outcome = talkOutcome(current, Date.now())
      if (outcome === 'wait')
        return
      if (outcome === 'failed') {
        endTalk("I didn't hear anything. Try again, or type your question.")
        return
      }
      const said = current.phrases.map((phrase) => phrase.text).join(' ')
      endTalk()
      // "Azimuth, …" said here is Azimuth's: his panel already took it from the same phrase.
      if (azimuthWakeQuery(said) === null)
        ask(wakeQuery(said) || said, 'voice', current.phrases.map((phrase) => phrase.id))
    }, 200)
    return () => clearInterval(check)
  }, [talk, ask, closeMic, endTalk, stopTalk])

  // Captions are on but nothing is there to write them: say so, the text box still works.
  const [captureDown, setCaptureDown] = useState(false)
  useEffect(() => {
    if (!listening || captureUp !== false) {
      setCaptureDown(false)
      return
    }
    // The worker joins a few seconds after the meeting starts.
    const wait = setTimeout(() => setCaptureDown(true), CAPTURE_WAIT_MS)
    return () => clearTimeout(wait)
  }, [listening, captureUp])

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
        // Only your own voice can call Anis: others saying its name do not.
        if (entry.speaker === 'You' && talkRef.current) {
          entry.wake = true
          talkRef.current.phrases.push({ id: entry.id, text })
          talkRef.current.lastAt = Date.now()
        } else if (entry.speaker === 'You') {
          const query = wakeQuery(text)
          if (query !== null) {
            entry.wake = true
            if (query.length >= 3) {
              ask(query, 'voice', [entry.id])
              setOpenSignal((n) => n + 1)
            } else {
              wakeUntilRef.current = Date.now() + WAKE_FOLLOW_MS
              setOpenSignal((n) => n + 1)
            }
          } else if (Date.now() < wakeUntilRef.current) {
            wakeUntilRef.current = 0
            entry.wake = true
            ask(text, 'voice', [entry.id])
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
        firedRef.current = { ...firedRef.current, [nudgeKey(entry.items[0])]: true }
      showNudges(due.map((entry) => ({ ...entry, id: feedId(), kind: 'nudge', nudge: entry.kind, at: elapsed })))
    }
    check()
    const interval = setInterval(check, NUDGE_CHECK_MS)
    return () => clearInterval(interval)
  }, [getElapsed, showNudges, brief.minutes, brief.items.length])

  // mawiid.anis.v1. Anyone: answers to their own questions, and the goal cards of the meeting's
  // brief. The point states (from the saved transcript) are the meeting's for the host, and those
  // of their private agenda (private: true, with its own cards) for anyone else. Each goal's card
  // shows once, whichever of this page or the server is first.
  useEffect(() => {
    if (!subscribeAnis)
      return
    return subscribeAnis((event) => {
      if (event.type === 'anis.answer') {
        showServerAnswer(event)
        return
      }
      // The points on this page are this person's own: the meeting's for the host, private otherwise.
      const own = Boolean(event.private) !== isHost
      if (event.type === 'anis.items') {
        if (own)
          setServerStates(statesFromServer(event.items))
        return
      }
      if (event.type !== 'anis.alert')
        return
      const key = own ? nudgeKey(event.item_keys[0]) : `meeting:${nudgeKey(event.item_keys[0])}`
      if (firedRef.current[key])
        return
      firedRef.current = { ...firedRef.current, [key]: true }
      const card = nudgeFromServer(event)
      showNudges([{ ...card, text: own ? card.text : `Meeting agenda: ${card.text}`, id: feedId(), kind: 'nudge', nudge: event.kind, at: getElapsed() }])
    })
  }, [isHost, subscribeAnis, getElapsed, showNudges, showServerAnswer])

  useEffect(() => {
    if (!nudge)
      return
    const hide = setTimeout(() => setNudge(null), NUDGE_SHOW_MS)
    return () => clearTimeout(hide)
  }, [nudge])

  // What Anis heard lasts as long as this tab, so a reload or the recap page still has it.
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
    roomCode,
    isHost,
    brief,
    setBrief,
    analysis,
    transcriptCount: transcript.length,
    listening,
    hearing,
    thinking: thinking > 0,
    feed,
    ask,
    talk,
    talkError,
    startTalk,
    stopTalk,
    captureDown,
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
