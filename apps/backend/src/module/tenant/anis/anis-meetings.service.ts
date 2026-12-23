import type { RedisClient } from 'bun'
import type { Static } from 'elysia'
import type { create_database_client } from '@db/client.db'
import type { lib_dto_payload } from '@lib/dto.lib'
import { lib_meeting_expires_at } from '@lib/retention.lib'
import { service_room } from '@module/main/participants/room.service'
import { service_vault_migration } from '@module/main/vault/vault-migration.service'
import { service_anis } from '@module/tenant/anis/anis.service'
import { service_anis_recap } from '@module/tenant/anis/anis-recap.service'
import type { dto_anis } from '@module/tenant/anis/anis.dto'

type meeting_view = Static<(typeof dto_anis.meetings.response)[200]>['data'][number]

// "My meetings": the rooms this user joined (main database, ids only), each read from its own
// vault through the same membership check as GET /anis/recap. Status and counts only; the recap
// and the private agenda are fetched per meeting, by their own endpoints.
export const service_anis_meetings = {
  async find(
    query: Static<typeof dto_anis.meetings.query>,
    payload: lib_dto_payload,
    database: ReturnType<typeof create_database_client>,
    redis: RedisClient,
  ): Promise<Static<(typeof dto_anis.meetings.response)[200]>> {
    const page = query.page ?? 1
    const take = query.take ?? 20
    const where = { user_id: payload.user_id, deleted_at: null }
    const [visits, rows] = await Promise.all([
      database.main_db.roomVisit.findMany({
        where,
        orderBy: [{ updated_at: 'desc' }, { room_visit_id: 'desc' }],
        skip: (page - 1) * take,
        take,
      }),
      database.main_db.roomVisit.count({ where }),
    ])
    const views = await Promise.all(
      visits.map(async (visit): Promise<meeting_view | null> => {
        let access
        try {
          access = await service_room.authorize(visit.room_uid, payload, database, redis)
        } catch {
          // Removed, banned, blocked or deleted since: not one of my meetings any more.
          return null
        }
        const { vault, room, member } = access
        return await service_vault_migration.run(room.room_uid, database, async () => {
          const host = member.room_member_role === 'host'
          const [draft, mine] = await Promise.all([
            vault.recapDraft.findFirst({ where: { room_id: room.room_id } }),
            host ? null : service_anis.private_load(vault, room.room_id, payload.user_id),
          ])
          const recap = service_anis_recap.view(room, draft, member.room_member_role)
          return {
            room_uid: room.room_uid,
            room_title: room.room_title,
            room_status: room.room_status,
            room_started_at: room.room_started_at,
            room_closed_at: room.room_closed_at,
            expires_at: lib_meeting_expires_at(room.room_closed_at),
            visited_at: visit.updated_at,
            room_member_role: member.room_member_role,
            recap_status: recap.status,
            can_confirm: recap.can_confirm,
            can_export: recap.status === 'confirmed',
            private_agenda:
              mine && mine.items.length
                ? {
                    covered: mine.items.filter((item) => item.room_private_item_state === 'covered').length,
                    total: mine.items.length,
                  }
                : null,
          }
        })
      }),
    )
    return {
      data: views.filter((view): view is meeting_view => view !== null),
      rows,
      pages: Math.ceil(rows / take),
      page,
      take,
    }
  },
}
