import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import type { RedisClient } from 'bun'
import type { create_database_client } from '@db/client.db'
import type { Room } from '@db/generated/tenant/client.ts'
import { create_test_redis, create_test_vault } from '@db/test-vault.db'
import { lib_error } from '@lib/error.lib'
import { service_room_route } from '@module/main/participants/room-route.service'
import { clerk_cache_clear, clerk_room } from '@agents/anis/clerk/clerk-room.ai'
import { ai_audit_verify } from '@ai/audit.ai'

const route_find = spyOn(service_room_route, 'find')
afterAll(() => route_find.mockRestore())

const room_uid = '00000000-0000-4000-8000-000000000002'
const database = {} as ReturnType<typeof create_database_client>
const started = new Date('2026-12-08T10:00:00.000Z')
const at = (seconds: number) => new Date(started.getTime() + seconds * 1000)

let fixture: Awaited<ReturnType<typeof create_test_vault>>
let room: Room
let redis: ReturnType<typeof create_test_redis>

async function brief(items: { key: string; title: string; critical?: boolean; hints?: string }[], minutes = 30) {
  await fixture.vault.roomBrief.create({ data: { room_id: room.room_id, user_id: 1, room_brief_goal: '', room_brief_minutes: minutes } })
  for (const [position, item] of items.entries())
    await fixture.vault.roomAgendaItem.create({
      data: {
        room_id: room.room_id,
        room_agenda_item_key: item.key,
        room_agenda_item_title: item.title,
        room_agenda_item_hints: item.hints ?? '',
        room_agenda_item_critical: item.critical ?? false,
        room_agenda_item_position: position,
        room_agenda_item_covered_span_ids: [],
      },
    })
}

let segment_counter = 0
async function say(user_id: number, text: string, seconds: number, translations: Record<string, string> = {}) {
  segment_counter++
  const transcript = await fixture.vault.transcript.create({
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
  for (const [translation_language, translation_text] of Object.entries(translations))
    await fixture.vault.translation.create({ data: { transcript_id: transcript.transcript_id, translation_language, translation_text } })
  return `SG_${segment_counter}`
}

const run = (seconds: number) => clerk_room.run(room_uid, database, redis.redis as unknown as RedisClient, at(seconds))
const items = async () =>
  (await fixture.vault.roomAgendaItem.findMany({ orderBy: { room_agenda_item_position: 'asc' } })).map((item) => ({
    key: item.room_agenda_item_key,
    state: item.room_agenda_item_state,
    hits: item.room_agenda_item_hits,
    span_ids: item.room_agenda_item_covered_span_ids,
    covered_at: item.room_agenda_item_covered_at,
  }))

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
  await fixture.vault.roomMember.create({ data: { room_id: room.room_id, user_id: 1, room_member_role: 'host', room_member_status: 'active' } })
  route_find.mockResolvedValue(fixture.vault as never)
})

afterEach(async () => {
  await fixture.close()
})

describe('clerk_room.run', () => {
  test('a later run reads only the phrases saved since the last one (long meetings, many rooms)', async () => {
    await brief([{ key: 'p1', title: 'Budget review', hints: 'costs' }])
    const s1 = await say(1, 'Costs first.', 60)
    expect(await run(70)).toMatchObject({ items: [{ state: 'covered', hits: 1 }] })
    // Proof that counted rows are not read again: one is changed in place (phrases are never
    // edited in Mawiid), and the run keeps its earlier count while adding the new phrases.
    await fixture.vault.transcript.updateMany({ where: { transcript_segment_id: s1 }, data: { transcript_text: 'Nothing to do with it.' } })
    await say(2, 'The costs of cloud doubled.', 90)
    await say(1, 'Costs again, then we stop.', 100)

    expect(await run(110)).toMatchObject({ ran: true, items: [{ key: 'p1', state: 'covered', hits: 3 }] })

    // A fresh agents service reads the room once, from the start.
    clerk_cache_clear()
    expect(await run(120)).toMatchObject({ items: [{ key: 'p1', state: 'covered', hits: 2 }] })
  })

  test('reads everything again when a counted phrase was removed', async () => {
    await brief([{ key: 'p1', title: 'Budget review', hints: 'costs' }])
    const s1 = await say(1, 'The costs of cloud doubled.', 60)
    expect(await run(100)).toMatchObject({ items: [{ state: 'covered', hits: 1 }] })

    await fixture.vault.transcript.updateMany({ where: { transcript_segment_id: s1 }, data: { deleted_at: new Date() } })

    expect(await run(110)).toMatchObject({ items: [{ state: 'open', hits: 0 }] })
  })

  test('marks points from the saved transcript and cites their phrases', async () => {
    await brief([
      { key: 'p1', title: 'Budget review', hints: 'costs' },
      { key: 'p2', title: 'Hiring plan mobile team' },
      { key: 'p3', title: 'Roadmap dates' },
    ])
    const s1 = await say(1, 'Let us look at the budget, costs went up.', 60)
    const s2 = await say(2, 'The costs of cloud doubled.', 90)
    const s3 = await say(2, 'One word on the hiring plan of the mobile team before we stop.', 120)

    const result = await run(130)

    expect(result).toMatchObject({
      ran: true,
      host_user_id: 1,
      changed_items: 2,
      alerts: [],
      items: [
        { key: 'p1', state: 'covered', hits: 2 },
        { key: 'p2', state: 'touched', hits: 1 },
        { key: 'p3', state: 'open', hits: 0 },
      ],
    })
    const [budget, hiring, roadmap] = await items()
    expect(budget).toMatchObject({ key: 'p1', state: 'covered', hits: 2, span_ids: [s1, s2] })
    expect(budget!.covered_at?.getTime()).toBe(at(130).getTime())
    expect(hiring).toMatchObject({ state: 'touched', hits: 1, span_ids: [s3], covered_at: null })
    expect(roadmap).toMatchObject({ state: 'open', hits: 0, span_ids: [] })

    const coverage = await fixture.vault.audit.findMany({ where: { audit_action: 'anis.coverage' } })
    expect(coverage).toHaveLength(1)
    expect(coverage[0]!.audit_metadata).toMatchObject({ changed_items: 2, states: { p1: 'covered', p2: 'touched', p3: 'open' } })

    // Nothing new: nothing written, and covered_at keeps the first time.
    expect(await run(200)).toMatchObject({ ran: true, changed_items: 0 })
    expect((await items())[0]!.covered_at?.getTime()).toBe(at(130).getTime())
  })

  test('reads saved translations, and skips questions to Anis', async () => {
    await brief([{ key: 'p1', title: 'Money', hints: 'budget' }])
    await say(3, 'الميزانية زادت بزاف', 30, { 'en-US': 'The budget went up a lot' })
    await say(1, 'Hey Anis, did we talk about the budget?', 40)

    await run(50)

    expect((await items())[0]).toMatchObject({ state: 'covered', hits: 1 })
  })

  test('saves a goal card once per goal, from the backend clock', async () => {
    await brief([{ key: 'p1', title: 'Budget review', critical: true }], 30)

    const first = await run(25 * 60)
    expect(first.ran && first.alerts.map((alert) => [alert.kind, alert.severity, alert.recipient_user_id])).toEqual([['goal_open', 'alert', 1]])
    expect(first.ran && first.alert_user_ids).toEqual([1])
    const again = await run(25 * 60 + 30)
    expect(again.ran && again.alerts).toEqual([])

    const saved = await fixture.vault.anisAlert.findMany()
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({ tenant_id: 'test-tenant', agent: 'anis' })
    // Both Clerk writes append audit, on the room's chain (architecture §9.1).
    const audits = await fixture.vault.audit.findMany({ orderBy: { audit_id: 'asc' } })
    expect(audits.map((audit) => audit.audit_action)).toEqual(['anis.alert'])
    expect(audits[0]!.audit_metadata).toMatchObject({ tenant_id: 'test-tenant', agent: 'anis', kind: 'goal_open', item_keys: ['p1'] })
    expect(await ai_audit_verify(fixture.vault, room.room_id)).toEqual({ ok: true, rows: 1 })
    expect(first.ran && first.alerts[0]!.anis_alert_id).toBe(saved[0]!.anis_alert_id)
    expect(saved[0]).toMatchObject({ anis_alert_kind: 'goal_open', anis_alert_goal_id: 'p1', anis_alert_title: '5 minutes left', anis_alert_item_keys: ['p1'], recipient_user_id: 1 })
  })

  test('every active member gets the goal cards, each goal its own; a phrase heard badly is not coverage', async () => {
    for (const [user_id, status] of [[2, 'active'], [3, 'waiting']] as const)
      await fixture.vault.roomMember.create({ data: { room_id: room.room_id, user_id, room_member_role: 'member', room_member_status: status } })
    await brief([{ key: 'p1', title: 'Budget', hints: 'costs' }, { key: 'p2', title: 'Venue', hints: 'hotel' }], 30)
    const unsure = await say(1, 'The costs doubled.', 60)
    await fixture.vault.transcript.updateMany({ where: { transcript_segment_id: unsure }, data: { transcript_confidence: 0.3 } })

    const first = await run(23 * 60)
    expect(first.ran && first.alerts.map((alert) => alert.item_keys)).toEqual([['p1'], ['p2']])
    expect(first.ran && first.alert_user_ids).toEqual([1, 2])
    expect(await fixture.vault.anisAlert.count()).toBe(2)
  })

  test('a question spoken to Anis covers nothing, even when it was counted before it was asked', async () => {
    await brief([{ key: 'p1', title: 'FX risks', hints: 'FX' }])
    const asked = await say(2, 'Did we cover FX?', 60)
    // Its phrase was saved first: counted, until the question that it was arrives.
    expect(await run(70)).toMatchObject({ items: [{ state: 'covered' }] })
    const ask = (user_id: number, ids: string[]) =>
      fixture.vault.anisQuestion.create({ data: { anis_question_uid: crypto.randomUUID(), room_id: room.room_id, user_id, anis_question_text: 'x', anis_question_span_ids: ids } })
    await ask(2, [asked])
    expect(await run(80)).toMatchObject({ items: [{ state: 'open', hits: 0 }] })
    // Someone else's phrase cannot be taken out of the meeting by naming it in a question.
    const said = await say(1, 'FX is hedged.', 90)
    await ask(2, [said])
    expect(await run(100)).toMatchObject({ items: [{ state: 'covered', hits: 1 }] })
  })

  test('no time alerts before the room starts or after it closes', async () => {
    await brief([{ key: 'p1', title: 'Budget review', critical: true }], 30)
    await fixture.vault.room.update({ where: { room_id: room.room_id }, data: { room_status: 'closed', room_closed_at: at(1500) } })

    const result = await run(1600)

    expect(result.ran && result.alerts).toEqual([])
    // The seal time comes from the vault, so the loop can let go after a restart.
    expect(result.ran && result.transcript_sealed_at).toEqual(new Date(at(1500).getTime() + 15_000))
  })

  test('an open room has no seal time', async () => {
    await brief([{ key: 'p1', title: 'Budget review' }], 30)
    expect(await run(60)).toMatchObject({ ran: true, transcript_sealed_at: null })
  })

  test('skips rooms without a brief, unknown rooms, and rooms another run holds', async () => {
    expect(await run(10)).toEqual({ ran: false, reason: 'no_brief', transcript_sealed_at: null })

    route_find.mockRejectedValueOnce(lib_error.room_not_found)
    expect(await run(10)).toEqual({ ran: false, reason: 'no_room' })

    await redis.redis.send('SET', [`anis:clerk:lock:${room_uid}`, 'other', 'NX', 'PX', '30000'])
    expect(await run(10)).toEqual({ ran: false, reason: 'locked' })
  })

  test('releases its lock', async () => {
    await brief([{ key: 'p1', title: 'Budget' }])
    await run(10)
    expect(redis.strings.has(`anis:clerk:lock:${room_uid}`)).toBe(false)
  })
})
