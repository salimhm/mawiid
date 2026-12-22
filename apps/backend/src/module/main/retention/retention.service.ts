import type { RedisClient } from 'bun'
import type { create_database_client } from '@db/client.db'
import { ai_audit_append } from '@ai/audit.ai'
import { ai_error_name } from '@ai/log.ai'
import { lib_retention, lib_retention_cutoff } from '@lib/retention.lib'
import type { room_vault } from '@module/main/participants/room.service'
import { service_vault_migration } from '@module/main/vault/vault-migration.service'

type database_client = ReturnType<typeof create_database_client>
type retention_room = { room_id: number; room_uid: string; room_closed_at: Date | null }

const retention_run_key = 'retention:run'
const retention_every_seconds = 24 * 60 * 60
// A vault that could not be cleaned is tried again after an hour, not the next day.
const retention_retry_seconds = 60 * 60
const retention_transaction_ms = 60_000
// A deleted meeting keeps its row, with no title, until its audit goes. The API never saves an
// empty title, so this also marks the meetings already done.
const purged_title = ''

// Retention (MAWIID-AI-BOOK §8): 90 days after a meeting ended, everything said, written or
// drafted in it is deleted for good; its audit rows and usage counts (ids, no content) go 365
// days after the last of them. A meeting that never ended is left alone.
export const service_retention = {
  // Meetings whose content is due, and rooms whose audit is. Reads only.
  async due(vault: room_vault, now = new Date(), purge_room_audits = true) {
    const { meeting_days, audit_days } = lib_retention()
    const audit_cutoff = lib_retention_cutoff(now, audit_days)
    const select = { room_id: true, room_uid: true, room_closed_at: true } as const
    const [meetings, emptied] = await Promise.all([
      vault.room.findMany({
        where: { room_status: 'closed', room_closed_at: { lt: lib_retention_cutoff(now, meeting_days) }, room_title: { not: purged_title } },
        select,
        orderBy: { room_closed_at: 'asc' },
      }),
      purge_room_audits
        ? vault.room.findMany({ where: { room_title: purged_title, room_closed_at: { lt: audit_cutoff } }, select })
        : [],
    ])
    // A room's audit is one hash chain: it goes whole, once its newest row is old enough, so what
    // is left always verifies.
    const audits: retention_room[] = []
    for (const room of emptied) {
      const recent = await vault.audit.findFirst({ where: { room_id: room.room_id, created_at: { gte: audit_cutoff } }, select: { audit_id: true } })
      if (!recent) audits.push(room)
    }
    return { meetings, audits }
  },

  // One meeting, all of it or nothing. Its own audit chain records that it was deleted.
  async purge_meeting(vault: room_vault, room: retention_room) {
    const where = { room_id: room.room_id }
    await vault.$transaction(
      async (transaction) => {
        // Children before their parents: the foreign keys do not cascade.
        const translations = await transaction.translation.deleteMany({ where: { transcript: where } })
        const transcripts = await transaction.transcript.deleteMany({ where })
        const messages = await transaction.message.deleteMany({ where })
        await transaction.actionProposal.deleteMany({ where })
        const recaps = await transaction.recapDraft.deleteMany({ where })
        await transaction.anisAlert.deleteMany({ where })
        await transaction.anisPrivateAlert.deleteMany({ where })
        const questions = await transaction.anisQuestion.deleteMany({ where })
        await transaction.roomAgendaItem.deleteMany({ where })
        await transaction.roomBrief.deleteMany({ where })
        await transaction.roomPrivateItem.deleteMany({ where })
        await transaction.roomPrivateBrief.deleteMany({ where })
        const flags = await transaction.adelFlag.deleteMany({ where })
        const queries = await transaction.azimuthQuery.deleteMany({ where })
        await transaction.roomMember.deleteMany({ where })
        const { deleted_at } = await transaction.room.findUniqueOrThrow({ where, select: { deleted_at: true } })
        await transaction.room.update({ where, data: { room_title: purged_title, deleted_at: deleted_at ?? new Date() } })
        await ai_audit_append(transaction, {
          room_id: room.room_id,
          room_uid: room.room_uid,
          user_id: null,
          agent: 'retention',
          action: 'retention.meeting.delete',
          metadata: {
            room_closed_at: room.room_closed_at?.toISOString() ?? null,
            transcripts: transcripts.count,
            translations: translations.count,
            messages: messages.count,
            recaps: recaps.count,
            questions: questions.count,
            flags: flags.count,
            queries: queries.count,
          },
        })
      },
      { timeout: retention_transaction_ms, maxWait: retention_transaction_ms },
    )
  },

  // What was left of a meeting: its audit chain, usage counts and empty row.
  async purge_audit(vault: room_vault, room: retention_room) {
    const where = { room_id: room.room_id }
    await vault.$transaction([
      vault.audit.deleteMany({ where }),
      vault.aiUsage.deleteMany({ where }),
      vault.room.delete({ where }),
    ])
  },

  // Every vault once. One that fails is logged and does not stop the others.
  async run(database: database_client, now = new Date()) {
    const result = { vaults: 0, meetings: 0, audits: 0, failed: 0 }
    // Vaults marked deleted too: they still hold their meetings.
    const vaults = await database.main_db.vault.findMany({ select: { vault_id: true, vault_database_url: true }, orderBy: { vault_id: 'asc' } })
    const stores = database.shared_vault ? vaults.slice(0, 1) : vaults
    for (const { vault_id, vault_database_url } of stores) {
      result.vaults++
      const vault = database.vault_db(vault_database_url)
      try {
        const due = await service_retention.due(vault, now, !database.shared_vault)
        for (const room of due.meetings) {
          // The links first: from here nobody can open the meeting, even if the rest has to be retried.
          await database.main_db.$transaction([
            database.main_db.roomVisit.deleteMany({ where: { room_uid: room.room_uid } }),
            database.main_db.roomRoute.updateMany({ where: { room_uid: room.room_uid, deleted_at: null }, data: { deleted_at: now } }),
          ])
          await service_vault_migration.run_vault(vault_database_url, () => service_retention.purge_meeting(vault, room))
          result.meetings++
        }
        for (const room of due.audits) {
          await service_vault_migration.run_vault(vault_database_url, () => service_retention.purge_audit(vault, room))
          result.audits++
        }
      } catch (error) {
        result.failed++
        // The name only: a database error can carry meeting text (red line 11).
        console.error('Retention failed for vault', vault_id, ai_error_name(error))
      }
    }
    return result
  },

  // Called often by the agents service; runs once a day, on one instance.
  async tick(database: database_client, redis: RedisClient, now = new Date()) {
    const mine = await redis.send('SET', [retention_run_key, now.toISOString(), 'NX', 'EX', String(retention_every_seconds)])
    if (!mine) return null
    try {
      const result = await service_retention.run(database, now)
      if (result.failed) await redis.send('EXPIRE', [retention_run_key, String(retention_retry_seconds)])
      return result
    } catch (error) {
      await redis.send('EXPIRE', [retention_run_key, String(retention_retry_seconds)])
      throw error
    }
  },
}
