import type { RedisClient } from 'bun'
import type { Static } from 'elysia'
import type { create_database_client } from '@db/client.db'
import type { lib_dto_payload } from '@lib/dto.lib'
import { lib_error } from '@lib/error.lib'
import { service_room } from '@module/main/participants/room.service'
import { service_vault_migration } from '@module/main/vault/vault-migration.service'
import { adel_flag_view } from '@agents/adel/adel.run.ai'
import { dto_adel } from '@module/tenant/adel/adel.dto'

// Adel's flags go to the host and the moderators only (guideline §8.5).
export const adel_flag_roles = ['host', 'moderator']

export const service_adel = {
  async flag_find(
    query: Static<typeof dto_adel.flag_find.query>,
    payload: lib_dto_payload,
    database: ReturnType<typeof create_database_client>,
    redis: RedisClient,
  ): Promise<Static<(typeof dto_adel.flag_find.response)[200]>> {
    const { vault, room, member } = await service_room.authorize(query.room_uid, payload, database, redis)
    if (member.room_member_status !== 'active' || !adel_flag_roles.includes(member.room_member_role)) throw lib_error.forbidden
    const flags = await service_vault_migration.run(room.room_uid, database, () =>
      // A flag on someone's own question is theirs alone.
      vault.adelFlag.findMany({ where: { room_id: room.room_id, adel_flag_user_id: null }, orderBy: { adel_flag_id: 'asc' } }),
    )
    return { data: flags.map((flag) => adel_flag_view(room.room_uid, flag)) }
  },
}
