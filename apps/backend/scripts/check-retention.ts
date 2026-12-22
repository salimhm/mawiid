// Lists what retention would delete now, in every vault. Deletes nothing.
//   bun run retention:check
import { create_database_client } from '@db/client.db'
import { ai_error_name } from '@ai/log.ai'
import { lib_retention } from '@lib/retention.lib'
import { service_retention } from '@module/main/retention/retention.service'

const { meeting_days, audit_days } = lib_retention()
const database = create_database_client()
console.log(`Meetings are kept ${meeting_days} days after they end, audit rows ${audit_days} days. Nothing is deleted by this command.`)
let meetings = 0
let failed = 0
for (const { vault_id, vault_database_url } of await database.main_db.vault.findMany({ orderBy: { vault_id: 'asc' } })) {
  try {
    const due = await service_retention.due(database.vault_db(vault_database_url))
    meetings += due.meetings.length
    for (const room of due.meetings) console.log(`vault ${vault_id}: meeting ${room.room_uid}, ended ${room.room_closed_at?.toISOString()}`)
    for (const room of due.audits) console.log(`vault ${vault_id}: audit of ${room.room_uid}`)
  } catch (error) {
    failed++
    console.error(`vault ${vault_id}: could not be read (${ai_error_name(error)})`)
  }
}
console.log(`${meetings} meeting(s) due${failed ? `, ${failed} vault(s) not read` : ''}.`)
await database.close()
process.exit(failed ? 1 : 0)
