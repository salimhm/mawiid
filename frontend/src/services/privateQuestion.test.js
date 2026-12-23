import { describe, expect, it } from 'bun:test'
import { createPrivateQuestion, meetingMicrophone, QUESTION_ATTRIBUTE, QUESTION_TOPIC, QUESTION_TRACK } from './privateQuestion'

// A LiveKit room that records what is done to it, in order.
function fakeRoom({ micOn = true, worker = true, listens = true } = {}) {
  const log = []
  const handlers = {}
  const texts = {}
  const mic = { source: 'microphone', trackSid: 'TR_mic', trackName: '', isMuted: !micOn }
  const publications = new Map([['TR_mic', mic]])
  const people = new Map([['user_2', { identity: 'user_2', isAgent: false, attributes: { [QUESTION_ATTRIBUTE]: 'true' } }]])
  if (worker)
    people.set('agent', { identity: 'agent', isAgent: true, attributes: worker === 'old' ? {} : { [QUESTION_ATTRIBUTE]: 'true' } })
  const room = {
    remoteParticipants: people,
    on: (event, handler) => { (handlers[event] ??= new Set()).add(handler) },
    off: (event, handler) => handlers[event]?.delete(handler),
    registerTextStreamHandler: (topic, handler) => { texts[topic] = handler },
    unregisterTextStreamHandler: (topic) => { delete texts[topic] },
    localParticipant: {
      trackPublications: publications,
      setMicrophoneEnabled: async (on) => { mic.isMuted = !on; log.push(on ? 'mic on' : 'mic off') },
      setTrackSubscriptionPermissions: (all, list) => log.push(all ? 'open to all' : ['only', Object.fromEntries(list.map((entry) => [entry.participantIdentity, entry.allowAll || entry.allowedTrackSids]))]),
      publishTrack: async (track, options) => {
        const publication = { source: options.source, trackSid: 'TR_q', trackName: options.name, isMuted: false }
        publications.set('TR_q', publication)
        log.push('publish')
        if (listens)
          setTimeout(() => handlers.localTrackSubscribed?.forEach((handler) => handler(publication)), 1)
        return publication
      },
      unpublishTrack: async () => { publications.delete('TR_q'); log.push('unpublish') },
    },
  }
  const say = (text, from = 'agent', sid = 'TR_q') =>
    texts[QUESTION_TOPIC]({ info: { attributes: { 'lk.transcribed_track_id': sid } }, readAll: async () => JSON.stringify({ text }) }, { identity: from })
  const emit = (event) => handlers[event]?.forEach((handler) => handler())
  return { room, log, say, emit, mic, publications }
}
const options = { createTrack: async () => ({ stop() {} }), tailMs: 1, listenerMs: 20, textMs: 30 }
const reason = (promise) => promise.then(() => 'ok', (error) => error.message)

describe('createPrivateQuestion', () => {
  it('mutes the meeting, closes the track to everyone but the worker before it exists, then puts all back', async () => {
    const { room, log, say, mic } = fakeRoom()
    const question = createPrivateQuestion(room, options)
    await question.start()
    expect(log).toEqual(['mic off', ['only', { user_2: ['TR_mic'], agent: true }], 'publish'])
    // The mic shown to the meeting is the muted one, not this track.
    expect(meetingMicrophone(room.localParticipant)).toBe(mic)
    const text = question.stop()
    setTimeout(() => {
      say('a lie', 'user_2')
      say('of another question', 'agent', 'TR_old')
      say(' did we cover FX? ')
    }, 5)
    expect(await text).toBe('did we cover FX?')
    expect(log.slice(3)).toEqual(['unpublish', 'open to all', 'mic on'])
  })

  it('a microphone that was off stays off, and one a moderator muted meanwhile too', async () => {
    for (const setup of [{ micOn: false }, { micOn: true }]) {
      const { room, log } = fakeRoom(setup)
      const question = createPrivateQuestion(room, options)
      await question.start()
      if (setup.micOn)
        question.forgetMicrophone()
      // The worker never answers: too slow is not the same as nothing said.
      expect(await question.stop()).toBeNull()
      expect(log).not.toContain('mic on')
    }
  })

  it('without a worker that knows private questions, nothing is published', async () => {
    for (const worker of [false, 'old']) {
      const { room, log } = fakeRoom({ worker })
      expect(await reason(createPrivateQuestion(room, options).start())).toBe('unavailable')
      expect(log).toEqual([])
    }
  })

  it('when nobody listens or there is no microphone it fails, and the meeting microphone comes back', async () => {
    const deaf = fakeRoom({ listens: false })
    expect(await reason(createPrivateQuestion(deaf.room, options).start())).toBe('unavailable')
    expect(deaf.log.slice(-3)).toEqual(['unpublish', 'open to all', 'mic on'])
    const refused = fakeRoom()
    expect(await reason(createPrivateQuestion(refused.room, { ...options, createTrack: async () => { throw new Error('denied') } }).start())).toBe('microphone')
    expect(refused.log).not.toContain('publish')
    expect(refused.mic.isMuted).toBe(false)
  })

  it('let go too early, or the connection drops: the track is gone', async () => {
    const early = fakeRoom({ listens: false })
    const question = createPrivateQuestion(early.room, options)
    const started = reason(question.start())
    await question.cancel()
    expect(await started).toBe('cancelled')
    expect(early.publications.has('TR_q')).toBe(false)
    const dropped = fakeRoom()
    const other = createPrivateQuestion(dropped.room, options)
    await other.start()
    dropped.emit('reconnecting')
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(dropped.publications.has('TR_q')).toBe(false)
    expect(other.active).toBe(false)
  })
})
