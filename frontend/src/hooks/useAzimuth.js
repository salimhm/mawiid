import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../services/api'
import { logger } from '../services/notifications'
import { ASK_INTERVAL_MS, QUESTION_MAX, QUESTION_MIN, azimuthWakeQuery, loadAsked, resultFrom, saveAsked } from '../lib/azimuth'

// After "Hey Azimuth" alone, your next phrase is the question.
const WAKE_FOLLOW_MS = 8000
// Azimuth answers within 10 s (AI_AZIMUTH_TIMEOUT_MS; not_sure past that). If the live answer
// is lost (a reconnect), the page reads it from GET /azimuth/ask after about 12 s, once more a
// few seconds later while it is still pending, then says nothing came back.
const READ_AGAIN_MS = [12000, 17000]

let localCounter = 0
const localId = () => `a${Date.now().toString(36)}${(localCounter++).toString(36)}`

// Azimuth for one meeting, for anyone in it. Each person's questions and answers are theirs:
// the server sends the answer to the asker only (mawiid.azimuth.v1).
//   enabled:          the room is connected
//   subscribeAzimuth: room.subscribeAzimuth
//   captions:         room.captions, to hear "Azimuth, …" in your own phrases
//   timer:            room.timer, for the meeting clock on each question
export function useAzimuth({ roomCode, enabled, subscribeAzimuth, captions, timer }) {
  const [entries, setEntries] = useState(() => (roomCode ? loadAsked(roomCode) : []))
  // 'unknown' until a question is sent, then 'on'. 'off': Azimuth is not running (503);
  // 'closed': the meeting has ended (410); 'forbidden': not a member of the room (403).
  const [availability, setAvailability] = useState('unknown')
  const [unseen, setUnseen] = useState(false)
  const [openSignal, setOpenSignal] = useState(0)
  const [listeningFor, setListeningFor] = useState(false)
  const panelVisibleRef = useRef(false)
  const timersRef = useRef(new Set())
  const lastSentRef = useRef(0)
  const queueRef = useRef(Promise.resolve())
  const wakeUntilRef = useRef(0)
  const seenRef = useRef(new Set())
  const startedAtRef = useRef(null)

  const getElapsed = useCallback(() => {
    const fromTimer = timer?.getSnapshot?.()
    if (typeof fromTimer === 'number')
      return fromTimer
    if (startedAtRef.current === null)
      startedAtRef.current = performance.now()
    return Math.floor((performance.now() - startedAtRef.current) / 1000)
  }, [timer])

  const later = useCallback((fn, ms) => {
    const id = setTimeout(() => {
      timersRef.current.delete(id)
      fn()
    }, ms)
    timersRef.current.add(id)
  }, [])
  useEffect(() => () => timersRef.current.forEach(clearTimeout), [])

  const entriesRef = useRef(entries)
  entriesRef.current = entries
  useEffect(() => {
    if (roomCode)
      saveAsked(roomCode, entries)
  }, [roomCode, entries])

  const update = useCallback((id, patch) => {
    setEntries((prev) => prev.map((entry) => (entry.id === id ? { ...entry, ...(typeof patch === 'function' ? patch(entry) : patch) } : entry)))
  }, [])

  const settle = useCallback((uid, source, status) => {
    const result = resultFrom(source)
    if (!result)
      return false
    // Someone else's question, or one already answered (the live event and GET both came).
    if (!entriesRef.current.some((entry) => entry.uid === uid && entry.status !== 'answered'))
      return true
    setEntries((prev) => prev.map((entry) => (entry.uid !== uid || entry.status === 'answered'
      ? entry
      : { ...entry, status: 'answered', failed: status === 'failed', result })))
    if (!panelVisibleRef.current)
      setUnseen(true)
    return true
  }, [])

  // The live answer may be lost (a reconnect): read it from the server instead.
  const readAgain = useCallback((id, uid, attempt = 0, delay) => {
    later(async () => {
      let pending = true
      try {
        const latest = await api.getAzimuthAnswer(roomCode, uid)
        if (latest?.status && latest.status !== 'pending' && settle(uid, latest, latest.status))
          pending = false
      } catch (error) {
        logger.warn('Azimuth', `Could not read the answer: ${error?.code || error}`)
      }
      if (!pending)
        return
      if (attempt + 1 < READ_AGAIN_MS.length)
        readAgain(id, uid, attempt + 1)
      else
        update(id, (entry) => (entry.status === 'pending' ? { status: 'late' } : {}))
    }, delay ?? READ_AGAIN_MS[attempt] - (attempt ? READ_AGAIN_MS[attempt - 1] : 0))
  }, [later, roomCode, settle, update])

  // One question to the server, spaced from the last one. segmentId: the phrase it was spoken in.
  const send = useCallback((id, question, segmentId) => {
    queueRef.current = queueRef.current.then(async () => {
      const wait = lastSentRef.current + ASK_INTERVAL_MS - Date.now()
      if (wait > 0)
        await new Promise((resolve) => setTimeout(resolve, wait))
      lastSentRef.current = Date.now()
      try {
        const asked = await api.askAzimuth(roomCode, question, segmentId)
        setAvailability('on')
        update(id, { uid: asked.azimuth_query_uid, status: 'pending', language: asked.language })
        readAgain(id, asked.azimuth_query_uid)
      } catch (error) {
        const code = error?.code || 'error'
        // 404 on a spoken question: the phrase is not this person's (or not saved): ask without it.
        if (segmentId && (code === 'not-found' || code === 'room-not-found' || error?.status === 404)) {
          send(id, question)
          return
        }
        if (code === 'agents-unavailable')
          setAvailability('off')
        else if (code === 'room-closed')
          setAvailability('closed')
        else if (code === 'forbidden')
          setAvailability('forbidden')
        else if (code !== 'too-many-requests')
          logger.warn('Azimuth', `Question not sent: ${code}`)
        update(id, { status: 'error', error: code })
      }
    })
  }, [later, readAgain, roomCode, update])

  // source: 'typed' or 'voice'.
  const ask = useCallback((question, { source = 'typed', segmentId } = {}) => {
    const text = String(question || '').replace(/\s+/g, ' ').trim().slice(0, QUESTION_MAX)
    if (text.length < QUESTION_MIN || !roomCode || availability === 'closed' || availability === 'forbidden')
      return false
    const id = localId()
    setEntries((prev) => [...prev, { id, question: text, source, at: getElapsed(), status: 'sending' }])
    send(id, text, source === 'voice' ? segmentId : undefined)
    return true
  }, [availability, getElapsed, roomCode, send])

  // Try again: the same question as a new one (the failure stays on the record).
  const retry = useCallback((entry) => ask(entry.question, { source: 'typed' }), [ask])

  // mawiid.azimuth.v1: the answers to this person's questions.
  useEffect(() => {
    if (!subscribeAzimuth)
      return
    return subscribeAzimuth((event) => {
      settle(event.azimuth_query_uid, event, event.status)
    })
  }, [subscribeAzimuth, settle])

  // After a reload: questions still waiting are read once from the server.
  useEffect(() => {
    if (!enabled || !roomCode)
      return
    for (const entry of entries)
      if (entry.uid && (entry.status === 'pending' || entry.status === 'sending'))
        readAgain(entry.id, entry.uid, READ_AGAIN_MS.length - 1, 400)
    // Once per connection; new questions schedule their own reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, roomCode])

  // "Azimuth, …" in your own phrases. Only your voice can call him: others saying the name do not.
  useEffect(() => {
    if (!enabled)
      return
    for (const turn of captions || []) {
      for (const segment of turn.segments) {
        const text = String(segment.text || '').trim()
        if (!text || segment.final === false || seenRef.current.has(segment.id))
          continue
        seenRef.current.add(segment.id)
        if ((segment.speaker || turn.speaker) !== 'You')
          continue
        const query = azimuthWakeQuery(text)
        if (query !== null) {
          if (query.length >= 3) {
            wakeUntilRef.current = 0
            setListeningFor(false)
            // The phrase as it was said, name included: the server reads the call itself.
            ask(text, { source: 'voice', segmentId: segment.id })
          } else {
            wakeUntilRef.current = Date.now() + WAKE_FOLLOW_MS
            setListeningFor(true)
            later(() => {
              if (Date.now() >= wakeUntilRef.current)
                setListeningFor(false)
            }, WAKE_FOLLOW_MS + 50)
          }
          setOpenSignal((n) => n + 1)
        } else if (Date.now() < wakeUntilRef.current) {
          wakeUntilRef.current = 0
          setListeningFor(false)
          ask(text, { source: 'voice', segmentId: segment.id })
        }
      }
    }
  }, [captions, enabled, ask, later])

  const pending = entries.filter((entry) => entry.status === 'sending' || entry.status === 'pending').length
  const last = entries.at(-1)

  return {
    enabled: Boolean(enabled && roomCode),
    entries,
    ask,
    retry,
    availability,
    // The needle searches while a question is out; it settles on teal when a figure came back.
    searching: pending > 0,
    found: Boolean(last?.status === 'answered' && !last.result?.refusal && !last.failed),
    listeningFor,
    unseen,
    markSeen: useCallback(() => setUnseen(false), []),
    clear: useCallback(() => setEntries((prev) => prev.filter((entry) => entry.status === 'sending' || entry.status === 'pending')), []),
    setPanelVisible: useCallback((visible) => {
      panelVisibleRef.current = visible
      if (visible)
        setUnseen(false)
    }, []),
    openSignal,
    requestOpen: useCallback(() => setOpenSignal((n) => n + 1), []),
    getElapsed,
  }
}
