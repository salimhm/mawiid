import { describe, expect, test } from 'bun:test'
import { createRoomSounds } from './roomSounds'

function setup({ state = 'running', resume } = {}) {
  const started = []
  let time = 10_000
  const param = { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} }
  const context = {
    state,
    currentTime: 0,
    destination: {},
    resume: resume ? () => resume((ms) => { time += ms }) : async () => {},
    close: async () => {},
    createGain: () => ({ gain: param, connect: (next) => next }),
    createOscillator: () => {
      const tone = { frequency: { value: 0 }, connect: (next) => next, start: () => started.push(tone.frequency.value), stop() {} }
      return tone
    },
  }
  const sounds = createRoomSounds({ createContext: () => context, now: () => time })
  return { sounds, started, wait: (ms) => { time += ms } }
}

describe('room sounds', () => {
  test('joining rises, leaving falls, a raised hand repeats one note', async () => {
    const { sounds, started } = setup()
    await sounds.play('joined')
    await sounds.play('left')
    await sounds.play('hand')
    expect(started[1]).toBeGreaterThan(started[0])
    expect(started[3]).toBeLessThan(started[2])
    expect(started[5]).toBe(started[4])
  })

  test('several people at once make one sound', async () => {
    const { sounds, wait } = setup()
    expect(await sounds.play('joined')).toBe(true)
    expect(await sounds.play('joined')).toBe(false)
    // A different event is still heard.
    expect(await sounds.play('hand')).toBe(true)
    wait(800)
    expect(await sounds.play('joined')).toBe(true)
  })

  test('your own reconnect does not sound like everyone leaving and joining', async () => {
    const { sounds, wait } = setup()
    sounds.pause()
    expect(await sounds.play('left')).toBe(false)
    sounds.resume()
    expect(await sounds.play('joined')).toBe(false)
    wait(1100)
    expect(await sounds.play('joined')).toBe(true)
  })

  test('a sound the browser held back for long is dropped, not played late', async () => {
    const { sounds, started } = setup({ state: 'suspended', resume: async (wait) => wait(5000) })
    expect(await sounds.play('joined')).toBe(false)
    expect(started).toEqual([])
  })

  test('nothing plays while deafened', async () => {
    const { sounds } = setup()
    sounds.setMuted(true)
    expect(await sounds.play('joined')).toBe(false)
    sounds.setMuted(false)
    expect(await sounds.play('joined')).toBe(true)
  })

  test('nothing plays after leaving', async () => {
    const { sounds } = setup()
    sounds.close()
    expect(await sounds.play('left')).toBe(false)
  })

  test('a device without sound does not break the meeting', async () => {
    const sounds = createRoomSounds({ createContext: () => { throw new Error('no audio') } })
    expect(await sounds.play('joined')).toBe(false)
  })
})
