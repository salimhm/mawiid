// Private agendas: a member other than the host keeps their own agenda for the meeting. Only its
// owner reads or writes it; the server Clerk follows it and alerts its owner only; Anis Voice
// reads it only for its owner's questions; the shared brief, the host's alerts and the recap
// never contain it.
import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import type { RedisClient } from 'bun'
import type { create_database_client } from '@db/client.db'
import type { Room, RoomMember } from '@db/generated/tenant/client.ts'
import { create_test_redis, create_test_vault } from '@db/test-vault.db'
import { lib_error } from '@lib/error.lib'
import { lib_room_stream_active_key } from '@lib/room-stream.lib'
import { service_room } from '@module/main/participants/room.service'
import { service_room_route } from '@module/main/participants/room-route.service'
import { service_anis } from '@module/tenant/anis/anis.service'
import { service_anis_meeting } from '@module/tenant/anis/anis-meeting.service'
import { clerk_cache_clear, clerk_room } from '@agents/anis/clerk/clerk-room.ai'
import { clerk_deliver } from '@agents/anis/clerk/clerk-deliver.ai'
import { anis_voice_ground } from '@agents/anis/voice/anis-voice.ground.ai'
import { ai_audit_verify } from '@ai/audit.ai'

const authorize = spyOn(service_room, 'authorize')
const route_find = spyOn(service_room_route, 'find')
afterAll(() => {
  authorize.mockRestore()
  route_find.mockRestore()
})

const room_uid = '00000000-0000-4000-8000-000000000017'
const database = {} as ReturnType<typeof create_database_client>
const started = new Date('2026-12-17T10:00:00.000Z')
const at = (seconds: number) => new Date(started.getTime() + seconds * 1000)
const host = { user_id: 1 }
const alice = { user_id: 2 }
const bob = { user_id: 3 }

let fixture: Awaited<ReturnType<typeof create_test_vault>>
let room: Room
let redis: ReturnType<typeof create_test_redis>
const send = () => redis.redis as unknown as RedisClient

beforeEach(async () => {
  clerk_cache_clear()
  fixture = await create_test_vault()
  redis = create_test_redis()
  room = await fixture.vault.room.create({
    data: {
      room_uid,
      room_title: 'Planning',
      room_type: 'group',
      room_status: 'live',
      room_visibility: 'private',
      room_max_participants: 10,
      user_id: 1,
      room_started_at: started,
    },
  })
  const members: Record<number, RoomMember> = {}
  for (const [user_id, role] of [[1, 'host'], [2, 'member'], [3, 'member']] as const)
    members[user_id] = await fixture.vault.roomMember.create({
      data: { room_id: room.room_id, user_id, room_member_role: role, room_member_status: 'active' },
    })
  authorize.mockImplementation((async (_uid: string, payload: { user_id: number }) => ({
    vault: fixture.vault,
    room: (await fixture.vault.room.findFirst({ where: { room_id: room.room_id } }))!,
    member: members[payload.user_id]!,
  })) as never)
  route_find.mockResolvedValue(fixture.vault as never)
})

afterEach(async () => {
  await fixture.close()
})

const item = (key: string, title: string, extra: Record<string, unknown> = {}) => ({
  room_agenda_item_key: key,
  room_agenda_item_title: title,
  ...extra,
})

let segment_counter = 0
async function say(user_id: number, text: string, seconds: number) {
  segment_counter++
  await fixture.vault.transcript.create({
    data: {
      room_id: room.room_id,
      user_id,
      transcript_segment_id: `SG_${segment_counter}`,
      transcript_language: 'en-US',
      transcript_text: text,
      transcript_started_ms: seconds * 1000,
      transcript_ended_ms: seconds * 1000 + 1500,
      created_at: at(seconds),
    },
  })
  return `SG_${segment_counter}`
}

const host_brief = () =>
  service_anis.brief_update({ room_uid, room_brief_goal: 'Close Q1', room_brief_minutes: 30, items: [item('p1', 'Budget review', { room_agenda_item_hints: 'budget' })] }, host, database, send())

const alice_brief = (minutes = 30) =>
  service_anis.private_brief_update(
    {
      room_uid,
      room_brief_goal: 'My own goal',
      room_brief_minutes: minutes,
      items: [item('a1', 'Hiring plan', { room_agenda_item_critical: true, room_agenda_item_hints: 'recruit' }), item('a2', 'Travel budget')],
    },
    alice,
    database,
    send(),
  )

describe('private agenda API', () => {
  test('a member saves their own agenda; it is audited with counts only and the Clerk follows the room', async () => {
    const saved = await alice_brief()
    expect(saved.data).toMatchObject({ room_uid, room_brief_goal: 'My own goal', room_brief_minutes: 30, room_brief_version: 1, alerts: [] })
    expect(saved.data.items.map((entry) => [entry.room_agenda_item_key, entry.room_agenda_item_position, entry.room_agenda_item_state])).toEqual([
      ['a1', 0, 'open'],
      ['a2', 1, 'open'],
    ])
    expect(redis.sets.get(lib_room_stream_active_key)?.has(room_uid)).toBe(true)
    const audit = await fixture.vault.audit.findFirst({ where: { audit_action: 'anis.private_brief.update' } })
    expect(audit?.user_id).toBe(2)
    expect(JSON.stringify(audit?.audit_metadata)).not.toContain('Hiring')
  })

  test('only its owner reads it: other members and the host get nothing', async () => {
    await alice_brief()
    expect((await service_anis.private_brief_find({ room_uid }, alice, database, send())).data?.items).toHaveLength(2)
    expect((await service_anis.private_brief_find({ room_uid }, bob, database, send())).data).toBeNull()
    expect((await service_anis.private_brief_find({ room_uid }, host, database, send())).data).toBeNull()
  })

  test('the shared brief never contains it, for anyone', async () => {
    await host_brief()
    await alice_brief()
    for (const who of [host, alice, bob]) {
      const shared = await service_anis.brief_find({ room_uid }, who, database, send())
      expect(shared.data?.items.map((entry) => entry.room_agenda_item_key)).toEqual(['p1'])
      expect(JSON.stringify(shared)).not.toContain('Hiring')
    }
  })

  test('two members each keep their own, with the same keys', async () => {
    await alice_brief()
    await service_anis.private_brief_update({ room_uid, room_brief_minutes: 20, items: [item('a1', 'Bob topic')] }, bob, database, send())
    expect((await service_anis.private_brief_find({ room_uid }, alice, database, send())).data?.items[0]?.room_agenda_item_title).toBe('Hiring plan')
    expect((await service_anis.private_brief_find({ room_uid }, bob, database, send())).data?.items[0]?.room_agenda_item_title).toBe('Bob topic')
  })

  test('an edit keeps the Clerk state of kept points and removes the others', async () => {
    await alice_brief()
    await fixture.vault.roomPrivateItem.updateMany({ where: { user_id: 2, room_private_item_key: 'a1' }, data: { room_private_item_state: 'covered' } })
    const edited = await service_anis.private_brief_update(
      { room_uid, room_brief_minutes: 45, items: [item('a1', 'Hiring plan v2')] },
      alice,
      database,
      send(),
    )
    expect(edited.data.room_brief_version).toBe(2)
    expect(edited.data.items.map((entry) => [entry.room_agenda_item_key, entry.room_agenda_item_title, entry.room_agenda_item_state])).toEqual([
      ['a1', 'Hiring plan v2', 'covered'],
    ])
  })

  test('the host writes the shared brief instead', async () => {
    await expect(
      service_anis.private_brief_update({ room_uid, room_brief_minutes: 30, items: [] }, host, database, send()),
    ).rejects.toBe(lib_error.forbidden)
  })

  test('refused once the room is closed, and for two points with the same key', async () => {
    await expect(
      service_anis.private_brief_update({ room_uid, room_brief_minutes: 30, items: [item('a1', 'A'), item('a1', 'B')] }, alice, database, send()),
    ).rejects.toBe(lib_error.bad_request)
    await fixture.vault.room.update({ where: { room_id: room.room_id }, data: { room_status: 'closed', room_closed_at: new Date() } })
    await expect(alice_brief()).rejects.toBe(lib_error.room_closed)
  })
})

describe('the Clerk follows private agendas', () => {
  const run = (seconds: number) => clerk_room.run(room_uid, database, send(), at(seconds))

  test('a room with only private agendas runs, and each owner gets their own states', async () => {
    await alice_brief()
    const first = await say(2, 'We must recruit two engineers.', 60)
    const second = await say(3, 'Recruit them before March.', 70)
    const result = await run(80)
    expect(result).toMatchObject({ ran: true, changed_items: 0, items: [], alerts: [] })
    if (!result.ran) throw new Error('not ran')
    expect(result.private).toEqual([
      {
        user_id: 2,
        changed_items: 1,
        items: [
          { key: 'a1', state: 'covered', hits: 2 },
          { key: 'a2', state: 'open', hits: 0 },
        ],
        alerts: [],
      },
    ])
    const saved = await fixture.vault.roomPrivateItem.findFirst({ where: { user_id: 2, room_private_item_key: 'a1' } })
    expect(saved).toMatchObject({ room_private_item_state: 'covered', room_private_item_hits: 2, room_private_item_covered_span_ids: [first, second] })
    // The host's brief is untouched; the audit chain still verifies.
    expect(await fixture.vault.roomAgendaItem.count()).toBe(0)
    expect((await ai_audit_verify(fixture.vault, room.room_id)).ok).toBe(true)
  })

  test("the host's points and each private agenda are counted apart, with the same key in both", async () => {
    await host_brief()
    await service_anis.private_brief_update({ room_uid, room_brief_minutes: 30, items: [item('p1', 'Hiring plan')] }, alice, database, send())
    await say(1, 'The budget review is done, budget approved.', 60)
    await say(2, 'And the budget again.', 70)
    const result = await run(80)
    if (!result.ran) throw new Error('not ran')
    expect(result.items).toEqual([{ key: 'p1', state: 'covered', hits: 2 }])
    expect(result.private[0]?.items).toEqual([{ key: 'p1', state: 'open', hits: 0 }])
  })

  test('private alerts go to their owner only, once each, never in the host alerts', async () => {
    await host_brief()
    await alice_brief(10)
    // 10 planned minutes: from minute 3, a card for each of the two open points.
    const result = await run(3 * 60 + 5)
    if (!result.ran) throw new Error('not ran')
    expect(result.alerts).toEqual([])
    expect(result.private[0]?.alerts.map((alert) => [alert.kind, alert.recipient_user_id])).toEqual([['goal_open', 2], ['goal_open', 2]])
    expect(await fixture.vault.anisAlert.count()).toBe(0)
    expect(await fixture.vault.anisPrivateAlert.count({ where: { user_id: 2, anis_private_alert_kind: 'goal_open' } })).toBe(2)

    // Once per point.
    const again = await run(3 * 60 + 40)
    if (!again.ran) throw new Error('not ran')
    expect(again.private[0]?.alerts).toEqual([])

    // The owner reads it with their agenda; the host's alerts do not have it.
    expect((await service_anis.private_brief_find({ room_uid }, alice, database, send())).data?.alerts.map((alert) => alert.kind)).toEqual(['goal_open', 'goal_open'])
    expect((await service_anis.brief_find({ room_uid }, host, database, send())).data?.alerts).toEqual([])

    // Delivery: the private alert and states to Alice's identity only, marked private.
    const events = clerk_deliver.events(room_uid, result)
    expect(events.map((entry) => [entry.identities, entry.event.type, (entry.event as { private?: true }).private])).toEqual([[['user_2'], 'anis.alert', true], [['user_2'], 'anis.alert', true]])
  })
})

describe('Anis Voice reads a private agenda for its owner only', () => {
  const scope = () => ({ vault: fixture.vault, room, database })

  test("the asker's own points follow the meeting's, as mine:<key>; nobody else's", async () => {
    await host_brief()
    await alice_brief()
    await service_anis.private_brief_update({ room_uid, room_brief_minutes: 30, items: [item('b1', 'Bob secret')] }, bob, database, send())

    const for_alice = await service_anis_meeting.agenda(scope(), alice.user_id)
    expect(for_alice.items.map((entry) => [entry.item_id, 'private' in entry])).toEqual([
      ['p1', false],
      ['mine:a1', true],
      ['mine:a2', true],
    ])
    expect(JSON.stringify(for_alice)).not.toContain('Bob secret')

    // No asker (the Scribe, the workflow): the meeting's brief only.
    expect((await service_anis_meeting.agenda(scope())).items.map((entry) => entry.item_id)).toEqual(['p1'])
    expect((await service_anis_meeting.agenda(scope(), host.user_id)).items.map((entry) => entry.item_id)).toEqual(['p1'])

    // Goals: the critical points of each agenda.
    expect((await service_anis_meeting.goals(scope(), alice.user_id)).goals.map((goal) => goal.goal_id)).toEqual(['p1', 'mine:a1'])
    expect(await service_anis_meeting.briefing(scope(), alice.user_id)).toMatchObject({ goal: 'Close Q1', private_goal: 'My own goal' })
  })

  test("the Citation Check accepts the asker's private ids only", async () => {
    await host_brief()
    await alice_brief()
    const for_alice = await service_anis_meeting.citable(scope(), alice.user_id)
    const for_bob = await service_anis_meeting.citable(scope(), bob.user_id)
    expect([...for_alice.goals.keys()]).toEqual(['p1', 'mine:a1', 'mine:a2'])
    expect([...for_bob.goals.keys()]).toEqual(['p1'])
  })

  test('the coverage answer names private points as "your agenda"', () => {
    const answer = anis_voice_ground(
      'What did we forget?',
      { answer: '', span_ids: [], covered: [], uncovered: [], not_sure: [] },
      {
        agenda: [
          { goal_id: 'p1', title: 'Budget review', critical: false, state: 'covered' },
          { goal_id: 'mine:a1', title: 'Hiring plan', critical: true, state: 'open', private: true },
        ],
        people: [],
      },
      'English',
    )
    expect(answer.answer).toBe('Not covered yet: Hiring plan (your agenda, critical). Covered: Budget review.')
    expect(answer.uncovered).toEqual([{ goal_id: 'mine:a1', title: 'Hiring plan', evidence: 'no covering span' }])
  })
})
