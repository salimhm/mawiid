import { describe, expect, test } from 'bun:test'
import { create_ai_slots } from '@ai/slots.ai'

describe('create_ai_slots', () => {
  test('never more than the maximum in flight', async () => {
    const slots = create_ai_slots(3)
    let peak = 0
    await Promise.all(
      Array.from({ length: 8 }, () =>
        slots.run(0, async () => {
          peak = Math.max(peak, slots.in_flight)
          await Bun.sleep(5)
        }),
      ),
    )
    expect(peak).toBe(3)
    expect(slots.in_flight).toBe(0)
  })

  test('a waiting call with a lower priority number goes first', async () => {
    const slots = create_ai_slots(1)
    const order: string[] = []
    let release!: () => void
    const first = slots.run(1, () => new Promise<void>((resolve) => (release = resolve)))
    const scribe = slots.run(3, async () => void order.push('scribe'))
    const voice = slots.run(0, async () => void order.push('voice'))
    await Bun.sleep(0)
    release()
    await Promise.all([first, scribe, voice])
    expect(order).toEqual(['voice', 'scribe'])
  })

  test('a failing call frees its slot', async () => {
    const slots = create_ai_slots(1)
    await expect(slots.run(0, async () => Promise.reject(new Error('x')))).rejects.toThrow('x')
    expect(await slots.run(0, async () => 'ok')).toBe('ok')
  })
})
