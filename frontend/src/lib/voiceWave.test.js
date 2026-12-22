import { describe, expect, test } from 'bun:test'
import { barLevels, createVoiceCheck, loudness } from './voiceWave'

const run = (check, level, from, ms) => {
  let state
  for (let now = from; now <= from + ms; now += 16)
    state = check(level, now)
  return state
}

describe('voice wave', () => {
  test('silence leaves every bar at rest, and full volume never passes 1', () => {
    expect(barLevels(new Uint8Array(256), 93.75)).toEqual([0, 0, 0, 0, 0])
    expect(barLevels(new Uint8Array(256).fill(255), 93.75)).toEqual([1, 1, 1, 1, 1])
  })

  test('a deep voice moves the middle bar the most', () => {
    const bins = new Uint8Array(256)
    bins.fill(200, 1, 4)
    const levels = barLevels(bins, 93.75)
    expect(Math.max(...levels)).toBe(levels[2])
  })

  test('works at a low sample rate, where the highest band is cut off', () => {
    expect(barLevels(new Uint8Array(128).fill(100), 31.25).every(Number.isFinite)).toBe(true)
  })

  test('loudness', () => {
    expect(loudness(new Float32Array(8))).toBe(0)
    expect(loudness(new Float32Array(8).fill(0.5))).toBeCloseTo(0.5)
  })
})

describe('voice check', () => {
  test('talking is heard, and a pause after it does not undo that', () => {
    const check = createVoiceCheck(0)
    expect(run(check, 0.1, 0, 400)).toBe('heard')
    expect(run(check, 0, 400, 20000)).toBe('heard')
  })

  test('a knock is not a voice', () => {
    const check = createVoiceCheck(0)
    expect(run(check, 0.5, 0, 80)).toBe('waiting')
  })

  test('nothing for a while is silent, until a voice does come', () => {
    const check = createVoiceCheck(0)
    expect(run(check, 0.001, 0, 7000)).toBe('waiting')
    expect(run(check, 0.001, 7000, 1500)).toBe('silent')
    expect(run(check, 0.1, 8500, 400)).toBe('heard')
  })
})
