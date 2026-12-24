import { describe, expect, test } from 'bun:test'
import { createMeetingOutput } from './meetingOutput'

// Like an <audio>: changing muted or volume tells the listeners.
function fakeAudio() {
  const listeners = new Set()
  let muted = false
  const element = {
    volume: 1,
    removed: false,
    get muted() { return muted },
    set muted(value) {
      muted = value
      listeners.forEach((listener) => listener({ target: element }))
    },
    addEventListener: (_, listener) => listeners.add(listener),
    removeEventListener: (_, listener) => listeners.delete(listener),
    remove() { this.removed = true },
  }
  return element
}

describe('meeting output', () => {
  test('deafen silences everyone, and undeafen brings them back', () => {
    const output = createMeetingOutput()
    const [a, b] = [fakeAudio(), fakeAudio()]
    output.add(a)
    output.add(b)
    output.setDeafened(true)
    expect([a.muted, b.muted, a.volume]).toEqual([true, true, 0])
    output.setDeafened(false)
    expect([a.muted, b.muted, a.volume]).toEqual([false, false, 1])
  })

  test('someone who starts talking while you are deafened is silent too', () => {
    const output = createMeetingOutput({ deafened: true })
    const late = fakeAudio()
    output.add(late)
    expect(late.muted).toBe(true)
  })

  test('turning your microphone on does not undo deafen (LiveKit unmutes every element)', () => {
    const output = createMeetingOutput({ deafened: true })
    const audio = fakeAudio()
    output.add(audio)
    audio.muted = false
    expect(audio.muted).toBe(true)
    output.setDeafened(false)
    expect(audio.muted).toBe(false)
  })

  test('leaving removes every element', () => {
    const output = createMeetingOutput()
    const audio = fakeAudio()
    output.add(audio)
    output.close()
    expect(audio.removed).toBe(true)
  })
})
