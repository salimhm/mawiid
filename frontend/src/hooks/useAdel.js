import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../services/api'
import { countBySeverity, groupByClause, loadReviewed, mergeFlags, saveReviewed } from '../lib/adel'

const ALERT_SHOW_MS = 30000

// Adel for one meeting, on a host's or moderator's page: the flags saved so far
// (GET /adel/flag), then each new one as it is raised (mawiid.adel.v1).
//   enabled:  this person may see flags (host or moderator) and the room is connected
//   captions: room.captions, only to say who spoke a flagged phrase and when. The phrase
//             itself is never shown: a flag must not repeat the sensitive value.
export function useAdel({ roomCode, enabled, subscribeAdel, captions, timer }) {
  const [flags, setFlags] = useState([])
  const [status, setStatus] = useState('idle') // idle | loading | ready | off | error
  const [reviewed, setReviewed] = useState(() => (roomCode ? loadReviewed(roomCode) : new Set()))
  const [alert, setAlert] = useState(null)
  const [unseen, setUnseen] = useState(0)
  const [openSignal, setOpenSignal] = useState(0)
  const [pulse, setPulse] = useState(0)
  const [retry, setRetry] = useState(0)
  const panelVisibleRef = useRef(false)
  const spansRef = useRef(new Map())

  const getElapsed = useCallback(() => {
    const seconds = timer?.getSnapshot?.()
    return typeof seconds === 'number' ? seconds : null
  }, [timer])

  // A new flag: the shield pulses; a high one also gets a card, unless the tab is open.
  const announce = useCallback((flag) => {
    setPulse((n) => n + 1)
    if (panelVisibleRef.current)
      return
    setUnseen((n) => n + 1)
    if (flag.severity === 'high')
      setAlert(flag)
  }, [])

  // The flags saved before this page opened (or before a reconnect).
  useEffect(() => {
    if (!enabled || !roomCode)
      return
    let cancelled = false
    setStatus((prev) => (prev === 'ready' ? prev : 'loading'))
    api.getAdelFlags(roomCode)
      // apiFetch returns the response's data: here, the list of flags.
      .then((data) => {
        if (cancelled)
          return
        setFlags((prev) => mergeFlags(prev, Array.isArray(data) ? data : []))
        setStatus('ready')
      })
      .catch((error) => {
        if (cancelled)
          return
        // 403: not host or moderator any more. Adel's tab goes away rather than show an error.
        setStatus(error?.status === 403 || error?.code === 'forbidden' ? 'off' : 'error')
      })
    return () => {
      cancelled = true
    }
  }, [enabled, roomCode, retry])

  // Live flags. One already known (from the list above) is not announced twice.
  useEffect(() => {
    if (!enabled || !subscribeAdel)
      return
    return subscribeAdel((flag) => {
      // About this person's own question: the Anis panel tells them, it is not a flag of the meeting.
      if (flag.private)
        return
      setFlags((prev) => {
        const next = mergeFlags(prev, [flag])
        if (next !== prev)
          queueMicrotask(() => announce(flag))
        return next
      })
    })
  }, [enabled, subscribeAdel, announce])

  // Who said each phrase, and when, from the captions this page received.
  useEffect(() => {
    for (const turn of captions || []) {
      for (const segment of turn.segments) {
        if (!spansRef.current.has(segment.id))
          spansRef.current.set(segment.id, { speaker: segment.speaker || turn.speaker, at: getElapsed() })
      }
    }
  }, [captions, getElapsed])

  useEffect(() => {
    if (!alert)
      return
    const hide = setTimeout(() => setAlert(null), ALERT_SHOW_MS)
    return () => clearTimeout(hide)
  }, [alert])

  const toggleReviewed = useCallback((flagIds, value) => {
    setReviewed((prev) => {
      const next = new Set(prev)
      for (const id of flagIds) {
        if (value)
          next.add(id)
        else
          next.delete(id)
      }
      if (roomCode)
        saveReviewed(roomCode, next)
      return next
    })
  }, [roomCode])

  const counts = useMemo(() => countBySeverity(flags), [flags])
  const groups = useMemo(() => groupByClause(flags), [flags])
  const open = flags.filter((flag) => !reviewed.has(flag.flag_id)).length

  return {
    enabled: enabled && status !== 'off',
    status,
    flags,
    groups,
    counts,
    open,
    reviewed,
    toggleReviewed,
    span: useCallback((spanId) => spansRef.current.get(spanId) || null, []),
    getElapsed,
    retry: useCallback(() => setRetry((n) => n + 1), []),
    alert,
    dismissAlert: useCallback(() => setAlert(null), []),
    unseen,
    pulse,
    openSignal,
    requestOpen: useCallback(() => setOpenSignal((n) => n + 1), []),
    setPanelVisible: useCallback((visible) => {
      panelVisibleRef.current = visible
      if (visible) {
        setUnseen(0)
        setAlert(null)
      }
    }, []),
  }
}
