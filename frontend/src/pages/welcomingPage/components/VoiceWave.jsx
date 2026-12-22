import { useEffect, useRef } from 'react'
import { barLevels, createVoiceCheck, loudness } from '../../../lib/voiceWave'

// The five bars of the logo's wave, in the logo's proportions: percent of the wave's height.
const BARS = [
  { height: 100, bottom: 0, grow: 34 },
  { height: 44.6, bottom: 13.5, grow: 78 },
  { height: 44.6, bottom: 34.5, grow: 92 },
  { height: 44.6, bottom: 13.5, grow: 78 },
  { height: 100, bottom: 0, grow: 34 },
]
const WIDTH = 202
const HEIGHT = 148
const BAR = 26
const PITCH = 44
const REST = [0, 0, 0, 0, 0]

// The wave moves with the microphone (`track`), and rolls by itself while `busy`.
// onVoice: 'waiting', 'heard' or 'silent', see lib/voiceWave.
export default function VoiceWave({ track, busy = false, onVoice, className = '' }) {
  const barsRef = useRef([])
  const dotRef = useRef(null)

  useEffect(() => {
    if (!track && !busy)
      return

    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const start = performance.now()
    const check = createVoiceCheck(start)
    let levels = REST
    let voice = 'waiting'
    let frame = 0
    let context = null
    let analyser = null
    let bins, samples

    if (track) {
      onVoice?.('waiting')
      try {
        context = new AudioContext()
        analyser = context.createAnalyser()
        analyser.fftSize = 512
        analyser.minDecibels = -78
        analyser.maxDecibels = -22
        analyser.smoothingTimeConstant = 0.55
        // Not connected to the speakers: nobody hears themselves.
        context.createMediaStreamSource(new MediaStream([track])).connect(analyser)
        context.resume().catch(() => {})
        bins = new Uint8Array(analyser.frequencyBinCount)
        samples = new Float32Array(analyser.fftSize)
      } catch {
        // No meter in this browser: the microphone itself still works.
        analyser = null
      }
    }

    const draw = (next) => {
      BARS.forEach(({ height, bottom, grow }, index) => {
        const bar = barsRef.current[index]
        if (!bar)
          return
        const extra = next[index] * grow
        bar.style.height = `${height + extra}%`
        bar.style.bottom = `${bottom - extra / 2}%`
      })
      if (dotRef.current)
        dotRef.current.style.bottom = `${BARS[2].bottom + BARS[2].height + (next[2] * BARS[2].grow) / 2 + 7}%`
    }

    const tick = (now) => {
      frame = requestAnimationFrame(tick)
      let target = REST
      if (busy) {
        target = BARS.map((_, index) => 0.35 + 0.35 * Math.sin((now - start) / 170 - index * 0.9))
      } else if (analyser && context.state === 'running') {
        analyser.getByteFrequencyData(bins)
        analyser.getFloatTimeDomainData(samples)
        target = barLevels(bins, context.sampleRate / analyser.fftSize)
        const heard = check(loudness(samples), now)
        if (heard !== voice) {
          voice = heard
          onVoice?.(voice)
        }
      }
      // Up fast, down slowly, like a level meter. Less motion: the bars barely move.
      levels = levels.map((level, index) => level + (target[index] * (calm ? 0.25 : 1) - level) * (target[index] > level ? 0.45 : 0.14))
      draw(levels)
    }
    frame = requestAnimationFrame(tick)

    return () => {
      cancelAnimationFrame(frame)
      context?.close().catch(() => {})
      draw(REST)
    }
  }, [track, busy, onVoice])

  const awake = Boolean(track) || busy
  return (
    <div aria-hidden='true' className={`relative ${className}`} style={{ aspectRatio: `${WIDTH} / ${HEIGHT}` }}>
      {BARS.map(({ height, bottom }, index) => (
        <span
          key={index}
          ref={(element) => { barsRef.current[index] = element }}
          className={`wave-settle absolute rounded-full transition-colors duration-500 ${awake ? 'bg-white' : 'bg-white/30'}`}
          style={{
            left: `${(index * PITCH * 100) / WIDTH}%`,
            width: `${(BAR * 100) / WIDTH}%`,
            height: `${height}%`,
            bottom: `${bottom}%`,
            animationDelay: `${index * 90}ms`,
          }}
        />
      ))}
      {/* The logo's red dot: the microphone is live. */}
      <span
        ref={dotRef}
        className={`absolute left-1/2 -translate-x-1/2 aspect-square rounded-full bg-primary-red_accent border-white transition-[opacity,scale] duration-300 ${track ? 'opacity-100 scale-100' : 'opacity-0 scale-0'}`}
        style={{ width: `${(BAR * 100) / WIDTH}%`, bottom: `${BARS[2].bottom + BARS[2].height + 7}%`, borderWidth: 'clamp(1px, 0.6vh, 5px)' }}
      />
    </div>
  )
}
