import type { AzimuthQuery, Room } from '@db/generated/tenant/client.ts'
import type { type_azimuth_answer } from '@contracts/room'
import { ai_audit_append } from '@ai/audit.ai'
import type { room_vault } from '@module/main/participants/room.service'

export type azimuth_query_usage = {
  profile: 'azimuth_planner' | 'azimuth_speaker'
  model: string
  tokens_in: number
  tokens_out: number
  latency_ms: number
  outcome: string
}

export type azimuth_query_save = {
  status: 'answered' | 'failed'
  outcome: string
  plan: unknown
  answer: type_azimuth_answer
  duration_ms: number
  usages: azimuth_query_usage[]
}

export const service_azimuth_query = {
  async find(vault: room_vault, azimuth_query_uid: string) {
    return await vault.azimuthQuery.findFirst({ where: { azimuth_query_uid, deleted_at: null } })
  },

  async find_room(vault: room_vault, room_id: number) {
    return await vault.room.findFirst({ where: { room_id, deleted_at: null } })
  },

  async find_phrase(vault: room_vault, room_id: number, transcript_segment_id: string) {
    return await vault.transcript.findFirst({
      where: { room_id, transcript_segment_id, deleted_at: null },
      include: { translations: { where: { deleted_at: null } } },
    })
  },

  async update(vault: room_vault, query: AzimuthQuery, room: Room, save: azimuth_query_save) {
    return await vault.$transaction(async (transaction) => {
      const updated = await transaction.azimuthQuery.updateMany({
        where: { azimuth_query_id: query.azimuth_query_id, azimuth_query_status: 'pending' },
        data: {
          azimuth_query_status: save.status,
          azimuth_query_plan: save.plan === null ? undefined : (save.plan as object),
          azimuth_query_view_id: save.answer.view_id,
          azimuth_query_grant_id: save.answer.grant_id,
          azimuth_query_gate_query_id: save.answer.query_id,
          azimuth_query_row_count: save.answer.row_count,
          azimuth_query_masked_columns: save.answer.masked_columns,
          azimuth_query_refusal: save.answer.refusal,
          azimuth_query_answer: save.answer,
          azimuth_query_duration_ms: save.duration_ms,
          answered_at: new Date(),
        },
      })
      if (updated.count === 0) return false
      for (const usage of save.usages)
        await transaction.aiUsage.create({
          data: {
            tenant_id: query.tenant_id,
            room_id: room.room_id,
            user_id: query.user_id,
            ai_usage_agent: 'azimuth',
            ai_usage_profile: usage.profile,
            ai_usage_model: usage.model,
            ai_usage_tokens_in: usage.tokens_in,
            ai_usage_tokens_out: usage.tokens_out,
            ai_usage_latency_ms: usage.latency_ms,
            ai_usage_outcome: usage.outcome,
          },
        })
      await ai_audit_append(transaction, {
        room_id: room.room_id,
        room_uid: room.room_uid,
        user_id: query.user_id,
        agent: 'azimuth',
        action: 'azimuth.answer',
        metadata: {
          azimuth_query_uid: query.azimuth_query_uid,
          outcome: save.outcome,
          view_id: save.answer.view_id,
          grant_id: save.answer.grant_id,
          query_id: save.answer.query_id,
          row_count: save.answer.row_count,
          masked_columns: save.answer.masked_columns.length,
          refusal: save.answer.refusal,
        },
      })
      return true
    })
  },
}
