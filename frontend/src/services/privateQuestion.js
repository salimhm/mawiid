import { createLocalAudioTrack, RoomEvent, Track } from 'livekit-client'

// A question to Anis that the meeting does not hear. While it is asked, the person's voice goes out
// on an audio track of its own that only the caption worker may receive: the LiveKit server enforces
// that, and it is told before the track exists. The meeting's microphone is muted meanwhile. The
// worker answers once, to this person only, with the words (services/ai, RoomPipeline.run_question).
// It never falls back to the meeting's microphone: when anything is missing, it fails.
// Keep in sync with services/ai/src/mawiid_ai/agent/pipeline.py
export const QUESTION_TRACK = 'mawiid.question'
export const QUESTION_TOPIC = 'mawiid.question.v1'
export const QUESTION_ATTRIBUTE = 'mawiid.private_questions'
const TRACK_ATTRIBUTE = 'lk.transcribed_track_id'

// The worker has to pick the track up before it is worth speaking.
const LISTENER_WAIT_MS = 5000
// The last words of a question, still being recognised after the button is let go.
const TEXT_WAIT_MS = 25000
// Speech that is under way when the button is let go.
const TAIL_MS = 250

const isQuestion = (publication) => (publication?.trackName ?? publication?.track?.name) === QUESTION_TRACK

// The meeting's microphone, never the question's track: both have the microphone as their source.
export function meetingMicrophone(participant) {
  return [...participant.trackPublications.values()].find((publication) => publication.source === Track.Source.Microphone && !isQuestion(publication))
}

export const isQuestionTrack = isQuestion

// The caption worker, when it knows private questions. An older one would treat the track as speech
// to the meeting and write it in everyone's captions, so it does not count.
export function questionWorkers(room) {
  return [...room.remoteParticipants.values()].filter((participant) => participant.isAgent && participant.attributes?.[QUESTION_ATTRIBUTE] === 'true')
}

export function createPrivateQuestion(room, { createTrack = createLocalAudioTrack, deviceId, tailMs = TAIL_MS, listenerMs = LISTENER_WAIT_MS, textMs = TEXT_WAIT_MS } = {}) {
  // One at a time. { track, publication, micWasOn, ended, waiting }
  let current = null
  const texts = new Map()

  const allowOnlyWorkers = () => {
    const local = room.localParticipant
    const shared = [...local.trackPublications.values()].filter((publication) => !isQuestion(publication)).map((publication) => publication.trackSid)
    const workers = new Set(questionWorkers(room).map((participant) => participant.identity))
    local.setTrackSubscriptionPermissions(
      false,
      [...room.remoteParticipants.values()].map((participant) => (workers.has(participant.identity)
        ? { participantIdentity: participant.identity, allowAll: true }
        : { participantIdentity: participant.identity, allowAll: false, allowedTrackSids: shared })),
    )
  }
  // Someone who joins during a question still gets the meeting's tracks, and not this one.
  const onJoin = () => {
    if (current)
      allowOnlyWorkers()
  }

  // Closes the private track first, then opens the meeting's microphone again if it was on.
  const close = async (question) => {
    if (question.closed)
      return
    question.closed = true
    question.track?.stop()
    try {
      if (question.track)
        await room.localParticipant.unpublishTrack(question.track, true)
    } catch {
      // Already gone with the connection.
    }
    if (current === question)
      current = null
    try {
      room.localParticipant.setTrackSubscriptionPermissions(true)
      if (question.micWasOn)
        await room.localParticipant.setMicrophoneEnabled(true)
    } catch {
      // The connection is gone: nothing to give back.
    }
  }

  const onText = async (reader, info) => {
    // Anyone can publish on a topic: only the worker is trusted.
    if (!room.remoteParticipants.get(info.identity)?.isAgent)
      return
    const sid = reader.info.attributes?.[TRACK_ATTRIBUTE]
    try {
      const { text } = JSON.parse(await reader.readAll())
      if (sid && typeof text === 'string')
        texts.get(sid)?.(text.trim().slice(0, 2000))
    } catch {
      // Not an answer: the wait ends by itself.
    }
  }
  const cancel = () => {
    const question = current
    if (!question)
      return Promise.resolve()
    question.cancelled = true
    return close(question)
  }

  room.registerTextStreamHandler(QUESTION_TOPIC, onText)
  room.on(RoomEvent.ParticipantConnected, onJoin)
  // A reconnection may publish tracks again: the question ends rather than risk being heard.
  room.on(RoomEvent.Reconnecting, cancel)
  room.on(RoomEvent.SignalReconnecting, cancel)

  return {
    get active() {
      return Boolean(current)
    },

    // Resolves once the worker is listening. Throws 'unavailable' when nobody can hear a question,
    // 'microphone' when the browser gives no microphone, 'cancelled' when it was let go meanwhile.
    async start() {
      if (current)
        throw new Error('busy')
      if (!questionWorkers(room).length)
        throw new Error('unavailable')
      const local = room.localParticipant
      const question = { micWasOn: Boolean(meetingMicrophone(local) && !meetingMicrophone(local).isMuted) }
      current = question
      const check = () => {
        if (question.cancelled)
          throw new Error('cancelled')
      }
      try {
        if (question.micWasOn)
          await local.setMicrophoneEnabled(false)
        check()
        // Before the track exists, on the same ordered connection: it is never open to others.
        allowOnlyWorkers()
        try {
          question.track = await createTrack({ ...(deviceId ? { deviceId } : {}), echoCancellation: true, noiseSuppression: true })
        } catch {
          throw new Error('microphone')
        }
        check()
        let onHeard
        const heard = new Promise((resolve) => {
          onHeard = (publication) => {
            if (isQuestion(publication))
              resolve(true)
          }
          room.on(RoomEvent.LocalTrackSubscribed, onHeard)
        })
        try {
          question.publication = await local.publishTrack(question.track, { name: QUESTION_TRACK, source: Track.Source.Microphone, stopMicTrackOnMute: false })
          check()
          const ok = await Promise.race([heard, new Promise((resolve) => setTimeout(() => resolve(false), listenerMs))])
          check()
          if (!ok)
            throw new Error('unavailable')
        } finally {
          room.off(RoomEvent.LocalTrackSubscribed, onHeard)
        }
      } catch (error) {
        await close(question)
        throw error
      }
    },

    // The button is let go: the words, '' when nothing was heard, null when they did not come in time.
    async stop() {
      const question = current
      if (!question?.publication)
        return ''
      const sid = question.publication.trackSid
      let timer
      const text = new Promise((resolve) => {
        texts.set(sid, resolve)
        timer = setTimeout(() => resolve(null), textMs)
      })
      try {
        await new Promise((resolve) => setTimeout(resolve, tailMs))
        await close(question)
        return await text
      } finally {
        clearTimeout(timer)
        texts.delete(sid)
      }
    },

    cancel,

    // The microphone picked during the meeting, for the next question.
    setDevice(next) {
      deviceId = next
    },

    // A moderator muted this person: the microphone is not opened again after the question.
    forgetMicrophone() {
      if (current)
        current.micWasOn = false
    },

    close() {
      cancel()
      room.unregisterTextStreamHandler(QUESTION_TOPIC)
      room.off(RoomEvent.ParticipantConnected, onJoin)
      room.off(RoomEvent.Reconnecting, cancel)
      room.off(RoomEvent.SignalReconnecting, cancel)
    },
  }
}
