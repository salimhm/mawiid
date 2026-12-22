import type { RedisClient } from 'bun'
import type { Static } from 'elysia'
import type { create_database_client } from '@db/client.db'
import { ai_audit_append } from '@ai/audit.ai'
import { lib_anis_cues } from '@lib/anis-cues.lib'
import type { lib_dto_payload } from '@lib/dto.lib'
import { lib_error } from '@lib/error.lib'
import { lib_agents_alive_key } from '@lib/room-stream.lib'
import { lib_tenant_id } from '@lib/tenant.lib'
import { service_room } from '@module/main/participants/room.service'
import { service_vault_migration } from '@module/main/vault/vault-migration.service'
import type { dto_anis } from '@module/tenant/anis/anis.dto'

// One at a time per person: the model is shared by every meeting.
const cues_interval_ms = 500

export const service_anis_cues = {
  // Cue words Anis proposes for one agenda point. Nothing is saved: the person keeps the ones they
  // want, and those are saved with the agenda.
  async suggest(
    body: Static<typeof dto_anis.cues.body>,
    payload: lib_dto_payload,
    database: ReturnType<typeof create_database_client>,
    redis: RedisClient,
  ): Promise<Static<(typeof dto_anis.cues.response)[200]>> {
    // Before the meeting there is no room yet.
    const access = body.room_uid ? await service_room.authorize(body.room_uid, payload, database, redis) : null
    if (access?.room.room_status === 'closed') throw lib_error.room_closed
    if (!(await redis.exists(lib_agents_alive_key))) throw lib_error.agents_unavailable
    const fresh = await redis.send('SET', [`anis:cues:user:${payload.user_id}`, '1', 'PX', String(cues_interval_ms), 'NX'])
    if (!fresh) throw lib_error.too_many_requests

    const reply = await lib_anis_cues.ask(redis, { title: body.title.trim(), goal: (body.goal ?? '').trim(), kept: body.kept ?? '' })
    if (access && reply) {
      const { vault, room } = access
      // Counts only: the title is the person's text.
      await service_vault_migration.run(room.room_uid, database, () =>
        vault.$transaction(async (transaction) => {
          await transaction.aiUsage.create({
            data: {
              tenant_id: lib_tenant_id(),
              room_id: room.room_id,
              user_id: payload.user_id,
              ai_usage_agent: 'anis',
              ai_usage_profile: 'anis_cues',
              ai_usage_model: reply.model,
              ai_usage_tokens_in: reply.tokens_in,
              ai_usage_tokens_out: reply.tokens_out,
              ai_usage_latency_ms: reply.latency_ms,
              ai_usage_outcome: reply.outcome,
            },
          })
          await ai_audit_append(transaction, {
            room_id: room.room_id,
            room_uid: room.room_uid,
            user_id: payload.user_id,
            agent: 'anis',
            action: 'anis.cues.suggest',
            metadata: { outcome: reply.outcome, cues: reply.cues.length },
          })
        }),
      )
    }
    if (reply?.outcome !== 'answered') throw lib_error.agents_unavailable
    return { data: { cues: reply.cues } }
  },
}
