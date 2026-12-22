// The logo's wave as a microphone check: what each of its five bars does with what the
// microphone hears.

// Which part of a voice moves each bar, in Hz. The deepest, strongest part is in the middle.
const BANDS = [
  { from: 1600, to: 2800, gain: 1.7 },
  { from: 400, to: 900, gain: 1.15 },
  { from: 90, to: 400, gain: 1 },
  { from: 900, to: 1600, gain: 1.4 },
  { from: 2800, to: 5000, gain: 1.9 },
]

// bins: an analyser's byte frequencies (0 to 255). binHz: how many Hz each one covers.
// Returns one level per bar, 0 (quiet) to 1 (loud).
export function barLevels(bins, binHz) {
  return BANDS.map(({ from, to, gain }) => {
    const first = Math.floor(from / binHz)
    const last = Math.min(Math.ceil(to / binHz), bins.length)
    if (last <= first)
      return 0
    let sum = 0
    for (let i = first; i < last; i++)
      sum += bins[i]
    return Math.min(1, (sum / (last - first) / 255) * gain)
  })
}

export function loudness(samples) {
  let sum = 0
  for (const sample of samples)
    sum += sample * sample
  return samples.length ? Math.sqrt(sum / samples.length) : 0
}

const VOICE = 0.012
// Long enough to be someone talking, not a knock on the desk.
const VOICE_MS = 250
const SILENT_MS = 8000

// Has the microphone picked up a voice yet? 'waiting', then 'heard' for good, or 'silent'
// when nothing came for a while: probably the wrong microphone, or muted on the computer.
export function createVoiceCheck(start) {
  let state = 'waiting'
  let loudMs = 0
  let last = start
  return (level, now) => {
    const passed = Math.min(now - last, 100)
    last = now
    if (state === 'heard')
      return state
    loudMs = level > VOICE ? loudMs + passed : Math.max(0, loudMs - passed / 4)
    if (loudMs >= VOICE_MS)
      state = 'heard'
    else if (now - start >= SILENT_MS)
      state = 'silent'
    return state
  }
}
