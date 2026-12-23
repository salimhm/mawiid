import { afterAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import '@db/test-vault.db'
import * as livekit from '@lib/livekit.lib'
import { room_topic } from '@contracts/room'
import { clerk_deliver } from '@agents/anis/clerk/clerk-deliver.ai'
import type { clerk_run_result } from '@agents/anis/clerk/clerk-room.ai'

const broadcast = spyOn(livekit, 'lib_livekit_broadcast')
afterAll(() => broadcast.mockRestore())

const room_uid = '00000000-0000-4000-8000-000000000005'
const created_at = new Date('2026-12-08T10:25:00.000Z')

const items = [
  { key: 'p1', state: 'covered' as const, hits: 3 },
  { key: 'p2', state: 'open' as const, hits: 0 },
]

function result(changed_items: number, alerts = 1): clerk_run_result {
  return {
    ran: true,
    transcript_sealed_at: null,
    host_user_id: 7,
    changed_items,
    items,
    alerts: Array.from({ length: alerts }, () => ({
      anis_alert_id: 41,
      kind: 'goal_open' as const,
      severity: 'alert' as const,
      title: '5 minutes left',
      text: 'Still open: “Roadmap”. Marked critical.',
      item_keys: ['p2'],
      goals: [{ goal_id: 'p2', title: 'Roadmap', state: 'open' as const }],
      minutes_left: 5,
      recipient_user_id: 7,
      created_at,
    })),
    alert_user_ids: [7, 8],
    private: [],
  }
}

beforeEach(() => {
  broadcast.mockReset()
  broadcast.mockResolvedValue(undefined as never)
})

describe('clerk_deliver', () => {
  test('sends each goal card to everyone in the meeting and the changed states to the host only, on mawiid.anis.v1', async () => {
    expect(await clerk_deliver.send(room_uid, result(2))).toBe(2)

    expect(broadcast).toHaveBeenNthCalledWith(
      1,
      room_uid,
      room_topic.anis,
      {
        type: 'anis.alert',
        room_uid,
        anis_alert_id: 41,
        kind: 'goal_open',
        severity: 'alert',
        title: '5 minutes left',
        text: 'Still open: “Roadmap”. Marked critical.',
        item_keys: ['p2'],
        goals: [{ goal_id: 'p2', title: 'Roadmap', state: 'open' }],
        minutes_left: 5,
        created_at: created_at.toISOString(),
      },
      ['user_7', 'user_8'],
    )
    expect(broadcast).toHaveBeenNthCalledWith(
      2,
      room_uid,
      room_topic.anis,
      { type: 'anis.items', room_uid, items },
      ['user_7'],
    )
  })

  test('no change, no alert: nothing sent', async () => {
    expect(await clerk_deliver.send(room_uid, result(0, 0))).toBe(0)
    expect(await clerk_deliver.send(room_uid, { ran: false, reason: 'no_brief', transcript_sealed_at: null })).toBe(0)
    expect(broadcast).not.toHaveBeenCalled()
  })

  test('a failed send is logged, not thrown: the alert is already saved', async () => {
    broadcast.mockRejectedValueOnce(new Error('livekit down'))
    const error = spyOn(console, 'error').mockImplementation(() => undefined)

    expect(await clerk_deliver.send(room_uid, result(1))).toBe(1)

    expect(error).toHaveBeenCalledTimes(1)
    error.mockRestore()
  })

  test('the packet fits the client limit', () => {
    for (const { event } of clerk_deliver.events(room_uid, result(1)))
      expect(new TextEncoder().encode(JSON.stringify(event)).byteLength).toBeLessThan(4096)
  })
})
