// Short sounds for what happens in the meeting: someone joins, someone leaves, a hand goes up.
// They are played by the browser from a few notes, so there are no audio files to load.
// Joining rises, leaving falls, and a raised hand is two quick high notes on one pitch.

const NOTES = {
  joined: [{ at: 0, hz: 523.25 }, { at: 0.11, hz: 783.99 }],
  left: [{ at: 0, hz: 587.33 }, { at: 0.12, hz: 392 }],
  hand: [{ at: 0, hz: 1046.5, short: true }, { at: 0.13, hz: 1046.5 }],
}

// Quiet enough to sit under someone's voice.
const VOLUME = 0.14
// Several people at once (a class arriving) make one sound, not a rattle.
const REPEAT_MS = 700
// After a reconnect LiveKit replays who left and joined meanwhile: wait for that to pass.
const SETTLE_MS = 1000
// A browser that holds sound back until a click may release it late: too late is not played.
const LATE_MS = 400

// Puts one sound on an audio context, at a time in its own clock (seconds).
export function scheduleSound(context, destination, name, start) {
  for (const { at, hz, short } of NOTES[name]) {
    const from = start + at
    const until = from + (short ? 0.12 : 0.34)
    const tone = context.createOscillator()
    const level = context.createGain()
    tone.type = 'sine'
    tone.frequency.value = hz
    // A fast rise and a fading tail: no click at either end.
    level.gain.setValueAtTime(0.0001, from)
    level.gain.exponentialRampToValueAtTime(VOLUME, from + 0.012)
    level.gain.exponentialRampToValueAtTime(0.0001, until)
    tone.connect(level).connect(destination)
    tone.start(from)
    tone.stop(until + 0.02)
  }
}

// For one meeting. speakerDeviceId: the speaker picked before joining, where supported.
export function createRoomSounds({ speakerDeviceId, createContext = () => new AudioContext(), now = Date.now } = {}) {
  let context = null
  let closed = false
  let quietUntil = 0
  let muted = false
  const lastPlayed = {}

  // An audio context knows the default speaker as '', not 'default'.
  const useSpeaker = async () => {
    if (speakerDeviceId && context?.setSinkId)
      await context.setSinkId(speakerDeviceId === 'default' ? '' : speakerDeviceId).catch(() => {})
  }

  const play = async (name) => {
    const asked = now()
    if (closed || muted || asked < quietUntil || asked - (lastPlayed[name] ?? -Infinity) < REPEAT_MS)
      return false
    lastPlayed[name] = asked
    try {
      if (!context) {
        context = createContext()
        await useSpeaker()
      }
      if (context.state !== 'running')
        await context.resume()
      if (closed || now() - asked > LATE_MS)
        return false
      scheduleSound(context, context.destination, name, context.currentTime + 0.01)
      return true
    } catch {
      // No sound on this device: the meeting goes on without it.
      return false
    }
  }

  return {
    play,
    // Deafened: no sound at all.
    setMuted: (next) => {
      muted = next
    },
    setSpeaker: (deviceId) => {
      speakerDeviceId = deviceId
      return useSpeaker()
    },
    // Your own connection dropped: what LiveKit reports now is not people coming and going.
    pause: () => {
      quietUntil = Infinity
    },
    resume: () => {
      quietUntil = now() + SETTLE_MS
    },
    close: () => {
      closed = true
      context?.close?.().catch(() => {})
      context = null
    },
  }
}
