import { join } from 'node:path'
import type { create_database_client } from '@db/client.db'
import { apply_migration } from '@db/utils.db'
import { lib_error } from '@lib/error.lib'

const vault_migration_directory = join(import.meta.dir, '../../../../prisma/tenant/migrations')

// Vaults created before a migration get it on first use: a query that hits a missing table
// applies the pending migrations to the room's vault, then runs once more.
export const service_vault_migration = {
  table_missing(error: unknown) {
    if (typeof error !== 'object' || error === null) return false
    if ('code' in error && error.code === 'P2021') return true
    return 'message' in error && String(error.message).includes('no such table')
  },

  async room(room_uid: string, database: ReturnType<typeof create_database_client>) {
    const route = await database.main_db.roomRoute.findFirst({
      where: { room_uid, deleted_at: null },
      select: { vault: { select: { vault_database_url: true } } },
    })
    if (!route) throw lib_error.room_not_found
    await apply_migration(route.vault.vault_database_url, vault_migration_directory, process.env.TURSODB_GROUP_TOKEN!)
  },

  async run<T>(room_uid: string, database: ReturnType<typeof create_database_client>, work: () => Promise<T>): Promise<T> {
    try {
      return await work()
    } catch (error) {
      if (!service_vault_migration.table_missing(error)) throw error
      await service_vault_migration.room(room_uid, database)
      return await work()
    }
  },
}
