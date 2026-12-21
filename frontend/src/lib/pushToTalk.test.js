import { describe, expect, it } from 'bun:test'
import { talkOutcome } from './pushToTalk'

const phrase = { id: 's', text: 'did we cover FX?' }

describe('talkOutcome', () => {
  it('waits while the button is down, whatever was heard', () => {
    expect(talkOutcome({ releasedAt: null, lastAt: 5, phrases: [phrase] }, 60000)).toBe('wait')
  })

  it('asks once the words that arrive after the release are followed by a silence', () => {
    const talk = { releasedAt: 1000, lastAt: 3000, phrases: [phrase] }
    expect(talkOutcome(talk, 3700)).toBe('wait')
    expect(talkOutcome(talk, 3800)).toBe('ask')
  })

  it('leaves time for the end of the question when only its start was heard', () => {
    const talk = { releasedAt: 1000, lastAt: 900, phrases: [phrase] }
    expect(talkOutcome(talk, 5000)).toBe('wait')
    expect(talkOutcome(talk, 5500)).toBe('ask')
  })

  it('gives up when nothing was heard', () => {
    const talk = { releasedAt: 1000, lastAt: 0, phrases: [] }
    expect(talkOutcome(talk, 10999)).toBe('wait')
    expect(talkOutcome(talk, 11000)).toBe('failed')
  })
})
