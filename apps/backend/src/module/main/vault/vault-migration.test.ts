// A vault made before a migration gets it on first use, whether the query misses a table or only a
// column (transcript_confidence and the alerts' goal id came later than their tables).
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { cp, mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PrismaLibSql } from '@prisma/adapter-libsql'
import type { create_database_client } from '@db/client.db'
import { PrismaClient } from '@db/generated/tenant/client.ts'
import { apply_migration } from '@db/utils.db'
import { service_vault_migration } from '@module/main/vault/vault-migration.service'

const migrations = join(import.meta.dir, '../../../../prisma/tenant/migrations')
const before = '20261221120000_anis_book_rules'
let directory: string
let url: string
let vault: PrismaClient
let database: ReturnType<typeof create_database_client>

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'mawiid-old-vault-'))
  url = `file:${join(directory, 'vault.db')}`
  const old = join(directory, 'migrations')
  for (const name of await readdir(migrations)) if (name < before) await cp(join(migrations, name), join(old, name), { recursive: true })
  await apply_migration(url, old, '')
  vault = new PrismaClient({ adapter: new PrismaLibSql({ url }) })
  database = { main_db: { roomRoute: { findFirst: async () => ({ vault: { vault_database_url: url } }) } } } as unknown as ReturnType<typeof create_database_client>
})

afterAll(async () => {
  await vault.$disconnect()
  await rm(directory, { recursive: true, force: true })
})

test('a missing column is a missing migration, on reads and writes; other errors are not', async () => {
  const read = await vault.transcript.findMany({ select: { transcript_confidence: true } }).catch((error) => error)
  const write = await vault.transcript
    .create({ data: { room_id: 1, user_id: 1, transcript_segment_id: 's', transcript_language: 'en-US', transcript_text: 'x', transcript_started_ms: 0, transcript_ended_ms: 1, transcript_confidence: 0.9 } })
    .catch((error) => error)
  expect([service_vault_migration.schema_missing(read), service_vault_migration.schema_missing(write)]).toEqual([true, true])
  expect(service_vault_migration.schema_missing(new Error('SQLITE_BUSY: database is locked'))).toBe(false)
})

test('the old vault is upgraded and the query runs, with its earlier alerts kept', async () => {
  const room = await vault.room.create({
    data: { room_uid: crypto.randomUUID(), room_title: 'Old', room_type: 'group', room_status: 'live', room_visibility: 'private', room_max_participants: 2, user_id: 1 },
  })
  await vault.$executeRaw`INSERT INTO anis_alert (room_id, anis_alert_kind, anis_alert_severity, anis_alert_title, anis_alert_text, anis_alert_item_keys, recipient_user_id) VALUES (${room.room_id}, 'closing', 'warn', 't', 'x', '[]', 1)`
  const alerts = await service_vault_migration.run(room.room_uid, database, () => vault.anisAlert.findMany())
  expect(alerts.map((alert) => [alert.anis_alert_kind, alert.anis_alert_goal_id])).toEqual([['closing', '']])
  // Two goals of one meeting each get a card now; the same goal does not get a second one.
  const card = async (goal: string) =>
    await vault.anisAlert.create({
      data: { room_id: room.room_id, anis_alert_kind: 'goal_open', anis_alert_goal_id: goal, anis_alert_severity: 'warn', anis_alert_title: 't', anis_alert_text: 'x', anis_alert_item_keys: [goal], recipient_user_id: 1 },
    })
  await card('a')
  await card('b')
  await expect(card('a')).rejects.toMatchObject({ code: 'P2002' })
})
