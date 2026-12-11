import type { RedisClient } from 'bun'
import type { Static } from 'elysia'
import type { create_database_client } from '@db/client.db'
import type { AzimuthQuery } from '@db/generated/tenant/client.ts'
import type { lib_dto_payload } from '@lib/dto.lib'
import { lib_error } from '@lib/error.lib'
import { lib_tenant_id } from '@lib/tenant.lib'
import { lib_azimuth_alive_key, lib_room_stream_append } from '@lib/room-stream.lib'
import { room_stream_event, type type_azimuth_answer } from '@contracts/room'
import { service_room } from '@module/main/participants/room.service'
import { service_vault_migration } from '@module/main/vault/vault-migration.service'
import { service_azimuth_query } from '@module/tenant/azimuth/azimuth-query.service'
import { dto_azimuth } from '@module/tenant/azimuth/azimuth.dto'
import { azimuth_language } from '@agents/azimuth/answer/answer.ai'

const azimuth_ask_interval_ms = 3000

export const service_azimuth = {
  query_view(query: AzimuthQuery) {
    return {
      azimuth_query_uid: query.azimuth_query_uid,
      status: query.azimuth_query_status,
      language: query.azimuth_query_language,
      answer: (query.azimuth_query_answer as type_azimuth_answer | null) ?? null,
      created_at: query.created_at,
      answered_at: query.answered_at,
    }
  },

  async ask(
    body: Static<typeof dto_azimuth.ask.body>,
    payload: lib_dto_payload,
    database: ReturnType<typeof create_database_client>,
    redis: RedisClient,
  ): Promise<Static<(typeof dto_azimuth.ask.response)[200]>> {
    const { vault, room } = await service_room.authorize(body.room_uid, payload, database, redis)
    if (room.room_status === 'closed') throw lib_error.room_closed
    if (!(await redis.exists(lib_azimuth_alive_key))) throw lib_error.agents_unavailable
    const fresh = await redis.send('SET', [`azimuth:ask:${room.room_uid}:${payload.user_id}`, '1', 'PX', String(azimuth_ask_interval_ms), 'NX'])
    if (!fresh) throw lib_error.too_many_requests

    const query = await service_vault_migration.run(room.room_uid, database, async () => {
      const phrase = body.transcript_segment_id ? await service_azimuth_query.find_phrase(vault, room.room_id, body.transcript_segment_id) : null
      if (body.transcript_segment_id && phrase?.user_id !== payload.user_id) throw lib_error.not_found
      const user = await database.main_db.user.findFirst({ where: { user_id: payload.user_id, deleted_at: null }, select: { user_language: true } })
      const question = body.question.trim()
      return await vault.azimuthQuery.create({
        data: {
          azimuth_query_uid: crypto.randomUUID(),
          room_id: room.room_id,
          tenant_id: lib_tenant_id(),
          user_id: payload.user_id,
          transcript_segment_id: phrase?.transcript_segment_id ?? null,
          azimuth_query_question: question,
          azimuth_query_language: azimuth_language(question, [phrase?.transcript_language, user?.user_language]),
        },
      })
    })
    await lib_room_stream_append(redis, room.room_uid, [
      {
        type: room_stream_event.azimuth_question,
        data: { room_uid: room.room_uid, azimuth_query_uid: query.azimuth_query_uid, user_id: payload.user_id },
      },
    ])
    return { data: service_azimuth.query_view(query) }
  },

  async ask_find(
    query: Static<typeof dto_azimuth.ask_find.query>,
    payload: lib_dto_payload,
    database: ReturnType<typeof create_database_client>,
    redis: RedisClient,
  ): Promise<Static<(typeof dto_azimuth.ask_find.response)[200]>> {
    const { vault, room } = await service_room.authorize(query.room_uid, payload, database, redis)
    const found = await service_vault_migration.run(room.room_uid, database, () => service_azimuth_query.find(vault, query.azimuth_query_uid))
    if (!found || found.room_id !== room.room_id || found.user_id !== payload.user_id) throw lib_error.not_found
    return { data: service_azimuth.query_view(found) }
  },
}
