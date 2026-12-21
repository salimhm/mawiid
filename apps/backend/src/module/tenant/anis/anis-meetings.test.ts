// "My meetings" (GET /anis/meetings): the rooms a user joined, across vaults, each read behind
// the membership check, with the recap status and the user's own private agenda counts only.
import { afterAll, afterEach, beforeEach, describe, expect, setSystemTime, spyOn, test } from 'bun:test'
import type { RedisClient } from 'bun'
import type { create_database_client } from '@db/client.db'
import { create_test_main_db, create_test_redis, create_test_vault } from '@db/test-vault.db'
import { lib_error } from '@lib/error.lib'
import { service_room } from '@module/main/participants/room.service'
import { service_room_route } from '@module/main/participants/room-route.service'
import { service_room_visit } from '@module/main/participants/room-visit.service'
import { service_anis_meetings } from '@module/tenant/anis/anis-meetings.service'

// Other test files replace the room service module (mock.module), so the membership check is
// stubbed here with the same rules: the room exists and is not deleted, I am a member, not banned.
const authorize = spyOn(service_room, 'authorize')
const route_find = spyOn(service_room_route, 'find')
afterAll(() => {
  authorize.mockRestore()
  route_find.mockRestore()
})

// The visit order is the time of the last join: each step sets the clock (another test file may
// have left it frozen).
let clock = Date.parse('2026-12-18T09:00:00.000Z')
const tick = () => setSystemTime(new Date((clock += 60000)))

const uid = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`
const recap = { summary: [], decisions: [], action_items: [], contributors: [], not_sure: [] }

let main: Awaited<ReturnType<typeof create_test_main_db>>
let tenant: Awaited<ReturnType<typeof create_test_vault>>
let redis: ReturnType<typeof create_test_redis>
let database: ReturnType<typeof create_database_client>

async function room(n: number, title: string, status: string, members: [number, string][], extra: Record<string, unknown> = {}) {
  return await tenant.vault.room.create({
    data: {
      room_uid: uid(n),
      room_title: title,
      room_type: 'group',
      room_status: status,
      room_visibility: 'private',
      room_max_participants: 12,
      user_id: members[0]![0],
      ...extra,
      room_members: { create: members.map(([user_id, role]) => ({ user_id, room_member_role: role, room_member_status: 'active' })) },
    },
  })
}

const find = (user_id: number, query = {}) =>
  service_anis_meetings.find(query, { user_id } as never, database, redis.redis as unknown as RedisClient)

beforeEach(async () => {
  tick()
  main = await create_test_main_db()
  tenant = await create_test_vault()
  redis = create_test_redis()
  database = { main_db: main.main_db } as unknown as ReturnType<typeof create_database_client>
  for (const user_id of [1, 2, 3])
    await main.main_db.user.create({ data: { user_id, user_first_name: `User${user_id}`, user_last_name: 'Test' } })
  route_find.mockResolvedValue(tenant.vault as never)
  authorize.mockImplementation((async (room_uid: string, payload: { user_id: number }) => {
    const room = await tenant.vault.room.findFirst({ where: { room_uid, deleted_at: null } })
    if (!room) throw lib_error.room_not_found
    const member = await tenant.vault.roomMember.findFirst({ where: { room_id: room.room_id, user_id: payload.user_id, deleted_at: null } })
    if (!member || member.room_member_banned_at) throw lib_error.forbidden
    return { vault: tenant.vault, room, member }
  }) as never)
})

afterEach(async () => {
  setSystemTime()
  await tenant.close()
  await main.close()
})

describe('room visits', () => {
  test('one row per user and meeting; joining again moves it to the top', async () => {
    await service_room_visit.record(database, 2, uid(1))
    await service_room_visit.record(database, 2, uid(2))
    tick()
    await service_room_visit.record(database, 2, uid(1))
    const rows = await main.main_db.roomVisit.findMany({ where: { user_id: 2 }, orderBy: { updated_at: 'desc' } })
    expect(rows.map((row) => row.room_uid)).toEqual([uid(1), uid(2)])
  })

  test('never throws: a failed save does not stop the join', async () => {
    const broken = { main_db: {} } as unknown as ReturnType<typeof create_database_client>
    const error = spyOn(console, 'error').mockImplementation(() => {})
    await expect(service_room_visit.record(broken, 2, uid(1))).resolves.toBeUndefined()
    expect(String(error.mock.calls[0]?.[0])).not.toContain('Planning')
    error.mockRestore()
  })
})

describe('GET /anis/meetings', () => {
  test('meeting A left early and meeting B: both listed, each with its own recap status', async () => {
    const a = await room(1, 'Meeting A', 'closed', [[1, 'host'], [2, 'member']], { room_closed_at: new Date('2026-12-18T10:00:00.000Z') })
    await room(2, 'Meeting B', 'live', [[3, 'host'], [2, 'member']])
    await tenant.vault.recapDraft.create({
      data: { room_id: a.room_id, recap_draft_body: recap, recap_draft_status: 'confirmed', confirmed_at: new Date() },
    })
    await tenant.vault.roomPrivateBrief.create({ data: { room_id: a.room_id, user_id: 2, room_private_brief_goal: 'mine', room_private_brief_minutes: 30 } })
    for (const [key, state] of [['x', 'covered'], ['y', 'open']] as const)
      await tenant.vault.roomPrivateItem.create({
        data: { room_id: a.room_id, user_id: 2, room_private_item_key: key, room_private_item_title: key, room_private_item_state: state, room_private_item_position: 0, room_private_item_covered_span_ids: [] },
      })
    await service_room_visit.record(database, 2, uid(1))
    tick()
    await service_room_visit.record(database, 2, uid(2))

    const result = await find(2)
    expect(result.rows).toBe(2)
    expect(result.data.map((meeting) => [meeting.room_title, meeting.recap_status, meeting.can_export])).toEqual([
      ['Meeting B', 'none', false],
      ['Meeting A', 'confirmed', true],
    ])
    // Kept 90 days after it ended; no date while a meeting is still going.
    expect(result.data.map((meeting) => meeting.expires_at?.toISOString() ?? null)).toEqual([null, '2027-03-18T10:00:00.000Z'])
    expect(result.data[1]!.private_agenda).toEqual({ covered: 1, total: 2 })
    expect(result.data[0]!.private_agenda).toBeNull()
    // Status and counts only: no recap body, no agenda titles.
    expect(JSON.stringify(result)).not.toContain('mine')
  })

  test('a draft: the host can confirm it, a member sees only that the host is reviewing', async () => {
    const a = await room(1, 'Meeting A', 'closed', [[1, 'host'], [2, 'member']])
    await tenant.vault.recapDraft.create({ data: { room_id: a.room_id, recap_draft_body: recap } })
    await service_room_visit.record(database, 1, uid(1))
    await service_room_visit.record(database, 2, uid(1))

    const [host] = (await find(1)).data
    const [member] = (await find(2)).data
    expect([host!.recap_status, host!.can_confirm, host!.can_export, host!.private_agenda]).toEqual(['draft', true, false, null])
    expect([member!.recap_status, member!.can_confirm, member!.can_export]).toEqual(['draft', false, false])
  })

  test('only my own visits, and not rooms I was banned from or that were deleted', async () => {
    await room(1, 'Kept', 'closed', [[1, 'host'], [2, 'member']])
    const banned = await room(2, 'Banned', 'closed', [[1, 'host'], [2, 'member']])
    await tenant.vault.roomMember.updateMany({ where: { room_id: banned.room_id, user_id: 2 }, data: { room_member_banned_at: new Date() } })
    await room(3, 'Deleted', 'closed', [[1, 'host'], [2, 'member']], { deleted_at: new Date() })
    await room(4, 'Not mine', 'closed', [[1, 'host'], [3, 'member']])
    for (const n of [1, 2, 3]) await service_room_visit.record(database, 2, uid(n))
    await service_room_visit.record(database, 3, uid(4))

    expect((await find(2)).data.map((meeting) => meeting.room_title)).toEqual(['Kept'])
  })

  test('pages', async () => {
    for (const n of [1, 2, 3]) {
      await room(n, `Meeting ${n}`, 'closed', [[1, 'host'], [2, 'member']])
      await service_room_visit.record(database, 2, uid(n))
      tick()
    }
    const second = await find(2, { page: 2, take: 2 })
    expect([second.rows, second.pages, second.page]).toEqual([3, 2, 2])
    expect(second.data.map((meeting) => meeting.room_title)).toEqual(['Meeting 1'])
  })
})
