// Retention (book §8): 90 days after a meeting ended its content is gone from every table, 365
// days after its last audit row the rest is. Real SQLite vaults, foreign keys on.
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import type { RedisClient } from 'bun'
import type { create_database_client } from '@db/client.db'
import { create_test_main_db, create_test_vault } from '@db/test-vault.db'
import { ai_audit_append, ai_audit_verify } from '@ai/audit.ai'
import { lib_retention } from '@lib/retention.lib'
import type { room_vault } from '@module/main/participants/room.service'
import { service_retention } from '@module/main/retention/retention.service'

const day = 24 * 60 * 60 * 1000
const now = new Date()
const ago = (days: number) => new Date(now.getTime() - days * day)
const secret = 'Atlas merger'

let main: Awaited<ReturnType<typeof create_test_main_db>>
let tenant: Awaited<ReturnType<typeof create_test_vault>>
let database: ReturnType<typeof create_database_client>
let vault_id: number

// A meeting with a row in every table a meeting writes to, the secret in each text.
async function meeting(closed_at: Date | null, extra: Record<string, unknown> = {}) {
  const { vault } = tenant
  const room = await vault.room.create({
    data: {
      room_uid: crypto.randomUUID(), room_title: secret, room_type: 'group', room_status: closed_at ? 'closed' : 'live', room_visibility: 'private', room_max_participants: 12, user_id: 1, room_closed_at: closed_at, ...extra,
      room_members: { create: [{ user_id: 1, room_member_role: 'host', room_member_status: 'active' }] },
    },
  })
  const room_id = room.room_id
  await vault.transcript.create({ data: { room_id, user_id: 1, transcript_segment_id: 's', transcript_language: 'en-US', transcript_text: secret, transcript_started_ms: 0, transcript_ended_ms: 1, translations: { create: [{ translation_language: 'fr-FR', translation_text: secret }] } } })
  await vault.message.create({ data: { room_id, user_id: 1, message_client_id: 'm', message_text: secret } })
  await vault.roomBrief.create({ data: { room_id, user_id: 1, room_brief_goal: secret, room_brief_minutes: 30 } })
  await vault.roomAgendaItem.create({ data: { room_id, room_agenda_item_key: 'p', room_agenda_item_title: secret, room_agenda_item_position: 0, room_agenda_item_covered_span_ids: [] } })
  await vault.roomPrivateBrief.create({ data: { room_id, user_id: 1, room_private_brief_goal: secret, room_private_brief_minutes: 30 } })
  await vault.roomPrivateItem.create({ data: { room_id, user_id: 1, room_private_item_key: 'p', room_private_item_title: secret, room_private_item_position: 0, room_private_item_covered_span_ids: [] } })
  await vault.anisAlert.create({ data: { room_id, anis_alert_kind: 'goal_open', anis_alert_severity: 'warn', anis_alert_title: 't', anis_alert_text: secret, anis_alert_item_keys: [], recipient_user_id: 1 } })
  await vault.anisPrivateAlert.create({ data: { room_id, user_id: 1, anis_private_alert_kind: 'goal_open', anis_private_alert_severity: 'warn', anis_private_alert_title: 't', anis_private_alert_text: secret, anis_private_alert_item_keys: [] } })
  await vault.anisQuestion.create({ data: { anis_question_uid: crypto.randomUUID(), room_id, user_id: 1, anis_question_text: secret } })
  await vault.aiUsage.create({ data: { room_id, ai_usage_agent: 'anis', ai_usage_profile: 'anis_voice', ai_usage_model: 'm', ai_usage_latency_ms: 1, ai_usage_outcome: 'answered' } })
  await vault.recapDraft.create({
    data: { room_id, recap_draft_body: { summary: secret }, action_proposals: { create: [{ room: { connect: { room_id } }, action_proposal_key: 'a', action_proposal_text: secret, action_proposal_span_ids: [] }] } },
  })
  await vault.adelFlag.create({ data: { adel_flag_uid: crypto.randomUUID(), room_id, adel_flag_pack_id: 'p', adel_flag_pack_version: '1', adel_flag_clause_id: 'c', adel_flag_severity: 'warn', adel_flag_detector_id: 'd', adel_flag_span_id: 's', adel_flag_span_ids: [], adel_flag_note: secret, adel_flag_source: 'rules' } })
  await vault.azimuthQuery.create({ data: { azimuth_query_uid: crypto.randomUUID(), room_id, tenant_id: 't', user_id: 1, azimuth_query_question: secret, azimuth_query_language: 'en' } })
  await ai_audit_append(vault, { room_id, room_uid: room.room_uid, user_id: 1, agent: 'anis', action: 'anis.answer' })
  await main.main_db.roomRoute.create({ data: { room_uid: room.room_uid, vault_id } })
  await main.main_db.roomVisit.create({ data: { room_uid: room.room_uid, user_id: 1 } })
  return room
}

// Every row of every table, except the ones named, that belongs to a room or holds its text.
async function tables(vault: room_vault) {
  const rows = await vault.$queryRawUnsafe<{ name: string }[]>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '\\_%' ESCAPE '\\'")
  const content: Record<string, unknown[]> = {}
  for (const { name } of rows) content[name] = await vault.$queryRawUnsafe<unknown[]>(`SELECT * FROM "${name}"`)
  return content
}
const text = (value: unknown) => JSON.stringify(value, (_key, entry) => (typeof entry === 'bigint' ? String(entry) : entry))

beforeEach(async () => {
  main = await create_test_main_db()
  tenant = await create_test_vault()
  await main.main_db.user.create({ data: { user_id: 1, user_first_name: 'A', user_last_name: 'B' } })
  vault_id = (await main.main_db.vault.create({ data: { vault_owner_type: 'user', vault_owner_id: 1, vault_database_url: 'file:test' } })).vault_id
  database = { main_db: main.main_db, vault_db: () => tenant.vault } as unknown as ReturnType<typeof create_database_client>
})
afterEach(async () => {
  await tenant.close()
  await main.close()
})

describe('retention', () => {
  test('90 days after the end: nothing said or written is left in any table', async () => {
    const room = await meeting(ago(91))
    const filled = Object.entries(await tables(tenant.vault)).filter(([, rows]) => rows.length).map(([name]) => name)
    // Every table is covered: a new one must be added to the meeting above and to the purge.
    expect(Object.keys(await tables(tenant.vault)).filter((name) => !filled.includes(name)).sort()).toEqual(['access', 'file'])

    expect(await service_retention.run(database, now)).toEqual({ vaults: 1, meetings: 1, audits: 0, failed: 0 })

    const left = await tables(tenant.vault)
    expect(Object.entries(left).filter(([, rows]) => rows.length).map(([name]) => name).sort()).toEqual(['ai_usage', 'audit', 'room'])
    expect(text(left)).not.toContain(secret)
    expect(await main.main_db.roomVisit.count()).toBe(0)
    expect(await main.main_db.roomRoute.count({ where: { deleted_at: null } })).toBe(0)
    // The deletion is on the room's chain, which still verifies.
    expect(await ai_audit_verify(tenant.vault, room.room_id)).toEqual({ ok: true, rows: 2 })
    expect(await tenant.vault.audit.findFirst({ where: { audit_action: 'retention.meeting.delete' } })).toMatchObject({ audit_metadata: { transcripts: 1, translations: 1, messages: 1, recaps: 1 } })
    // Once.
    expect(await service_retention.run(database, now)).toMatchObject({ meetings: 0, audits: 0 })
  })

  test('kept: a meeting of 89 days, one that never ended; a deleted meeting goes like the others', async () => {
    const recent = await meeting(ago(89))
    const live = await meeting(null, { created_at: ago(400) })
    const deleted = await meeting(ago(100), { deleted_at: ago(99) })
    expect((await service_retention.due(tenant.vault, now)).meetings.map((room) => room.room_uid)).toEqual([deleted.room_uid])
    await service_retention.run(database, now)
    for (const room of [recent, live]) {
      expect(await tenant.vault.transcript.count({ where: { room_id: room.room_id } })).toBe(1)
      expect(await tenant.vault.recapDraft.count({ where: { room_id: room.room_id } })).toBe(1)
      expect(await main.main_db.roomVisit.count({ where: { room_uid: room.room_uid } })).toBe(1)
    }
    expect(await tenant.vault.room.findUnique({ where: { room_id: deleted.room_id } })).toMatchObject({ room_title: '', deleted_at: ago(99) })
  })

  test('the audit goes whole, 365 days after its newest row', async () => {
    const room = await meeting(ago(91))
    await service_retention.run(database, now)
    const later = (days: number) => new Date(now.getTime() + days * day)
    expect(await service_retention.run(database, later(364))).toMatchObject({ audits: 0 })
    expect(await ai_audit_verify(tenant.vault, room.room_id)).toMatchObject({ ok: true })
    expect(await service_retention.run(database, later(366))).toMatchObject({ audits: 1 })
    expect(Object.values(await tables(tenant.vault)).flat()).toEqual([])
  })

  test('a failure leaves the meeting whole and out of reach, and is tried again', async () => {
    await meeting(ago(91))
    const error = spyOn(console, 'error').mockImplementation(() => {})
    // The last step fails: everything before it is undone.
    await tenant.vault.$executeRawUnsafe("CREATE TRIGGER stop BEFORE INSERT ON audit BEGIN SELECT RAISE(ABORT, 'Atlas merger'); END")
    expect(await service_retention.run(database, now)).toMatchObject({ meetings: 0, failed: 1 })
    expect(await tenant.vault.transcript.count()).toBe(1)
    expect(await tenant.vault.recapDraft.count()).toBe(1)
    expect(await main.main_db.roomVisit.count()).toBe(0)
    expect(text(error.mock.calls)).not.toContain(secret)
    error.mockRestore()
    await tenant.vault.$executeRawUnsafe('DROP TRIGGER stop')
    expect(await service_retention.run(database, now)).toMatchObject({ meetings: 1, failed: 0 })
  })

  test('runs once a day, and again within the hour after a failure', async () => {
    const sent: string[][] = []
    let held = false
    const redis = { send: async (command: string, args: string[]) => {
      sent.push([command, ...args])
      if (command !== 'SET') return 1
      if (held) return null
      held = true
      return 'OK'
    } } as unknown as RedisClient
    expect(await service_retention.tick(database, redis, now)).toMatchObject({ vaults: 1, failed: 0 })
    expect(sent[0]!.slice(-3)).toEqual(['NX', 'EX', '86400'])
    expect(await service_retention.tick(database, redis, now)).toBeNull()
    held = false
    const run = spyOn(service_retention, 'run').mockResolvedValue({ vaults: 1, meetings: 0, audits: 0, failed: 1 })
    await service_retention.tick(database, redis, now)
    expect(sent.at(-1)).toEqual(['EXPIRE', 'retention:run', '3600'])
    run.mockRestore()
  })
})

test('a wrong setting never shortens retention', () => {
  expect(lib_retention({})).toEqual({ meeting_days: 90, audit_days: 365 })
  for (const value of ['', ' ', '0', '-5', '0.5', 'ninety']) expect(lib_retention({ RETENTION_MEETING_DAYS: value }).meeting_days).toBe(90)
  expect(lib_retention({ RETENTION_MEETING_DAYS: '400', RETENTION_AUDIT_DAYS: '30' })).toEqual({ meeting_days: 400, audit_days: 400 })
})
