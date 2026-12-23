import type { create_database_client } from '@db/client.db'

// The meetings a user joined, across vaults, for "My meetings" (GET /anis/meetings). Only the
// user id and the room uid go to the main database: what the room holds stays in its vault.
export const service_room_visit = {
  // Best effort: a meeting is never refused because this list could not be updated.
  async record(database: ReturnType<typeof create_database_client>, user_id: number, room_uid: string) {
    try {
      await database.main_db.roomVisit.upsert({
        where: { user_id_room_uid: { user_id, room_uid } },
        create: { user_id, room_uid },
        update: { deleted_at: null },
      })
    } catch {
      console.error('Could not save the room visit', room_uid)
    }
  },
}
