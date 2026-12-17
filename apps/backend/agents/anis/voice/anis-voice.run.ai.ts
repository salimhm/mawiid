import type { RedisClient } from 'bun'
import type { LanguageModel } from 'ai'
import type { create_database_client } from '@db/client.db'
import { lib_error } from '@lib/error.lib'
import type { type_anis_answer } from '@contracts/room'
import { service_room_route } from '@module/main/participants/room-route.service'
import { service_vault_migration } from '@module/main/vault/vault-migration.service'
import { service_anis_meeting, type anis_meeting_scope } from '@module/tenant/anis/anis-meeting.service'
import { ai_model_id } from '@agents/registery'
import { ai_answer_not_sure, ai_citation_check } from '@ai/citation.ai'
import { ai_audit_append } from '@ai/audit.ai'
import { ai_error_name } from '@ai/log.ai'
import { ai_metrics } from '@ai/metrics.ai'
import { lib_tenant_id } from '@lib/tenant.lib'
import { agent_anis_voice } from '@agents/anis/voice/anis-voice.agent'
import { anis_voice_ground } from '@agents/anis/voice/anis-voice.ground.ai'
import { ai_profile, ai_profile_settings } from '@ai/profile.ai'
import type { ai_slots } from '@ai/slots.ai'

// A question that waited the whole budget in the queue still gets one short try.
const voice_min_call_ms = 1_000

const not_sure_reason = {
  timeout: 'Anis took too long to answer. Ask again in a moment.',
  invalid: 'Anis could not give an answer in the expected form.',
  error: 'Anis is not available right now.',
} as const

export type anis_voice_outcome = {
  room_uid: string
  anis_question_uid: string
  user_id: number
  status: 'answered' | 'failed'
  answer: type_anis_answer
}

export type anis_voice_reply = {
  answer: Omit<type_anis_answer, 'question_id'>
  status: 'answered' | 'failed'
  outcome: string
  latency_ms: number
  dropped: number
  result: Awaited<ReturnType<typeof agent_anis_voice>>
}

// One question in one room: the agent within the time left, then the Citation Check. Nothing
// is saved here; the callers write the answer, ai_usage and the audit. On a timeout or an error
// the answer is not_sure with the reason, never a guess (guideline §5.5).
export async function anis_voice_reply(
  scope: anis_meeting_scope,
  text: string,
  options: { model?: LanguageModel; timeout_ms?: number; slots?: ai_slots; user_id: number | null; asked_at?: Date },
): Promise<anis_voice_reply> {
  // The asker waits at most the profile's timeout (8 s, sprint "done when"), counted from the
  // question, so time spent in the queue for a model slot is part of it.
  const asked_at = (options.asked_at ?? new Date()).getTime()
  const call = () => {
    const budget_ms = options.timeout_ms ?? ai_profile_settings('anis_voice').timeout_ms
    const left_ms = Math.min(budget_ms, budget_ms - (Date.now() - asked_at))
    return agent_anis_voice(text, { user_id: options.user_id, scope }, { model: options.model, timeout_ms: Math.max(voice_min_call_ms, left_ms) })
  }
  const started = Date.now()
  const result = options.slots ? await options.slots.run(ai_profile.anis_voice.priority, call) : await call()
  const latency_ms = Date.now() - started

  let answer: anis_voice_reply['answer']
  let dropped = 0
  if (result.success) {
    const checked = ai_citation_check(result.data, await service_anis_meeting.citable(scope, options.user_id))
    // Then the facts the platform knows: coverage from the Clerk, presence from LiveKit.
    answer = anis_voice_ground(text, checked.answer, result.meeting)
    dropped = checked.dropped
  } else {
    answer = ai_answer_not_sure(not_sure_reason[result.reason])
  }
  // The answer may be empty when the list is the answer (architecture §5.1).
  const has_answer = Boolean(answer.answer || answer.covered.length || answer.uncovered.length)
  const status = result.success && has_answer ? 'answered' : 'failed'
  const outcome = result.success ? (status === 'answered' ? 'answered' : 'empty') : result.reason
  return { answer, status, outcome, latency_ms, dropped, result }
}

// Answers one saved question: the agent, then the Citation Check, then the vault (answer,
// ai_usage, audit). On a timeout or an error the answer is not_sure with the reason, never a
// guess (guideline §5.5). Returns null when the question is unknown or already answered.
export async function anis_voice_answer(
  room_uid: string,
  anis_question_uid: string,
  database: ReturnType<typeof create_database_client>,
  redis: RedisClient,
  options: { model?: LanguageModel; model_id?: string; timeout_ms?: number; slots?: ai_slots } = {},
): Promise<anis_voice_outcome | null> {
  let vault: Awaited<ReturnType<typeof service_room_route.find>>
  try {
    vault = await service_room_route.find(room_uid, database, redis)
  } catch (error) {
    if (error === lib_error.room_not_found) return null
    throw error
  }
  return await service_vault_migration.run(room_uid, database, async () => {
    const question = await vault.anisQuestion.findFirst({ where: { anis_question_uid } })
    if (!question || question.anis_question_status !== 'pending') return null
    const room = await vault.room.findFirst({ where: { room_id: question.room_id } })
    if (!room) return null
    const scope = { vault, room, database, redis }
    const reply = await anis_voice_reply(scope, question.anis_question_text, {
      ...options,
      user_id: question.user_id,
      asked_at: question.created_at,
    })
    const answer: type_anis_answer = { question_id: anis_question_uid, ...reply.answer }
    const { status, outcome, latency_ms, dropped } = reply
    if (!reply.result.success) {
      // Ids, the reason and the error's name only: a model error can carry meeting text (red line 11).
      console.error('Anis Voice failed', room_uid, anis_question_uid, reply.result.reason, ai_error_name(reply.result.error))
    }
    const result = reply.result
    const tenant_id = lib_tenant_id()

    await vault.$transaction(async (transaction) => {
      await transaction.anisQuestion.update({
        where: { anis_question_id: question.anis_question_id },
        data: { anis_question_status: status, anis_question_answer: answer, answered_at: new Date() },
      })
      // Counts and timing only, never the prompt body (red line 11).
      await transaction.aiUsage.create({
        data: {
          tenant_id,
          room_id: room.room_id,
          user_id: question.user_id,
          ai_usage_agent: 'anis',
          ai_usage_profile: 'anis_voice',
          ai_usage_model: options.model_id ?? ai_model_id(),
          ai_usage_tokens_in: result.success ? result.tokens_in : 0,
          ai_usage_tokens_out: result.success ? result.tokens_out : 0,
          ai_usage_latency_ms: latency_ms,
          ai_usage_outcome: outcome,
        },
      })
      await ai_audit_append(transaction, {
        room_id: room.room_id,
        room_uid,
        user_id: question.user_id,
        agent: 'anis',
        action: 'anis.answer',
        metadata: { anis_question_uid, outcome, dropped, span_ids: answer.span_ids.length },
      })
    })
    ai_metrics.voice_answer(outcome, latency_ms)
    return { room_uid, anis_question_uid, user_id: question.user_id, status, answer }
  })
}
