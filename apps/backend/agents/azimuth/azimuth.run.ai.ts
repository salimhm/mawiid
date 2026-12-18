import type { LanguageModel } from 'ai'
import type { AzimuthQuery, Room } from '@db/generated/tenant/client.ts'
import type { create_database_client } from '@db/client.db'
import type { type_azimuth_answer, type_azimuth_refusal } from '@contracts/room'
import { ai_model_id } from '@agents/registery'
import { ai_profile, ai_profile_settings } from '@ai/profile.ai'
import { ai_error_name, ai_failure_reason } from '@ai/log.ai'
import { ai_metrics } from '@ai/metrics.ai'
import type { ai_slots } from '@ai/slots.ai'
import type { room_vault } from '@module/main/participants/room.service'
import { service_azimuth_query, type azimuth_query_usage } from '@module/tenant/azimuth/azimuth-query.service'
import {
  azimuth_row_cap,
  azimuth_speaker_rows_max,
  enum_azimuth_language,
  type type_ai_agent_input,
  type type_azimuth_language,
  type type_azimuth_plan_input,
  type type_azimuth_reply,
} from '@agents/constant/types'
import { ai_router_term_match } from '@agents/workflow/router'
import { azimuth_catalog_approved, azimuth_catalog_read, azimuth_view_title } from '@agents/azimuth/catalog/catalog.ai'
import { agent_azimuth_planner } from '@agents/azimuth/planner/azimuth-planner.agent'
import { agent_azimuth_speaker } from '@agents/azimuth/speaker/azimuth-speaker.agent'
import { azimuth_gate_status, azimuth_query_execute_gated, azimuth_query_propose, type azimuth_gate } from '@agents/azimuth/gate/gate-client.ai'
import {
  azimuth_compose,
  azimuth_figure_check,
  azimuth_fill,
  azimuth_language,
  azimuth_model_reason,
  azimuth_no_rows,
  azimuth_not_sure_reason,
  azimuth_numbers,
  azimuth_refusal_text,
  azimuth_source_line,
  azimuth_template,
  type type_azimuth_not_sure,
} from '@agents/azimuth/answer/answer.ai'

export type azimuth_runtime = {
  database: ReturnType<typeof create_database_client>
  vault: room_vault
  room: Room
  query: AzimuthQuery
  gate: azimuth_gate | null
  slots?: ai_slots
  model?: LanguageModel
  model_id?: string
  timeout_ms?: number
}

export type azimuth_result = { reply: type_azimuth_reply; model: string; latency_ms: number; saved: boolean }

type azimuth_ids = { view_id?: string | null; grant_id?: string | null; query_id?: string | null }

export const azimuth_runtime_key = 'azimuth'

const azimuth_min_call_ms = 1_000
const azimuth_gate_min_ms = 500
const azimuth_failed_outcomes = new Set(['timeout', 'source_error', 'expired', 'model_timeout', 'model_invalid', 'model_error', 'gate_error', 'gate_off', 'error'])

export function azimuth_timeout_ms(env: Record<string, string | undefined> = process.env) {
  const value = Number(env.AI_AZIMUTH_TIMEOUT_MS)
  return Number.isFinite(value) && value >= 2_000 && value <= 120_000 ? value : 10_000
}

export function azimuth_query_language(query: Pick<AzimuthQuery, 'azimuth_query_language' | 'azimuth_query_question'>): type_azimuth_language {
  const saved = query.azimuth_query_language as type_azimuth_language
  return enum_azimuth_language.includes(saved) ? saved : azimuth_language(query.azimuth_query_question)
}

function azimuth_model_name(runtime: Pick<azimuth_runtime, 'model_id'>) {
  if (runtime.model_id) return runtime.model_id
  try {
    return ai_model_id()
  } catch {
    return 'unknown'
  }
}

function azimuth_gate_not_sure(reason: string | null): type_azimuth_not_sure {
  if (reason === 'timeout' || reason === 'source_error' || reason === 'expired') return reason
  return 'plan_invalid'
}

export async function azimuth_answer(input: type_ai_agent_input, runtime: azimuth_runtime): Promise<azimuth_result> {
  const { query, room, vault, database } = runtime
  const started = Date.now()
  const asked_at = query.created_at.getTime()
  const deadline = asked_at + (runtime.timeout_ms ?? azimuth_timeout_ms())
  const left = () => deadline - Date.now()
  const language = azimuth_query_language(query)
  const usages: azimuth_query_usage[] = []
  let plan: type_azimuth_plan_input | null = null
  let view_title: string | null = null

  const finish = async (answer: Omit<type_azimuth_answer, 'question_id' | 'span'>, outcome: string): Promise<azimuth_result> => {
    const full: type_azimuth_answer = { question_id: query.azimuth_query_uid, ...answer, span: 'none' }
    const status = azimuth_failed_outcomes.has(outcome) ? 'failed' : 'answered'
    const latency_ms = Date.now() - started
    const saved = await service_azimuth_query.update(vault, query, room, { status, outcome, plan, answer: full, duration_ms: latency_ms, usages })
    ai_metrics.azimuth_answer(outcome, Date.now() - asked_at)
    return { reply: { ...full, view_title, status, outcome }, model: usages[0]?.model ?? 'none', latency_ms, saved }
  }
  const refuse = (refusal: type_azimuth_refusal, text: string, outcome: string, ids: azimuth_ids = {}) =>
    finish({ answer: text, view_id: ids.view_id ?? null, grant_id: ids.grant_id ?? null, query_id: ids.query_id ?? null, row_count: 0, masked_columns: [], refusal }, outcome)
  const not_sure = (code: type_azimuth_not_sure, outcome: string = code, ids: azimuth_ids = {}) =>
    refuse('not_sure', azimuth_refusal_text('not_sure', language, { reason: azimuth_not_sure_reason(code, language) }), outcome, ids)

  if (input.user_id !== query.user_id || input.tenant_id !== query.tenant_id) return await not_sure('model_error', 'error')
  if (!runtime.gate) return await not_sure('model_error', 'gate_off')
  const gate = runtime.gate
  const gate_signal = () => AbortSignal.timeout(Math.max(azimuth_gate_min_ms, left()))
  let status: Awaited<ReturnType<typeof azimuth_gate_status>>
  try {
    status = await azimuth_gate_status(gate, gate_signal())
  } catch (error) {
    console.error('Azimuth gate failed', room.room_uid, query.azimuth_query_uid, 'status', ai_error_name(error))
    return await not_sure(ai_failure_reason(error) === 'timeout' ? 'timeout' : 'source_error', 'gate_error')
  }
  if (!status.configured) return await refuse('gate_unconfigured', azimuth_refusal_text('gate_unconfigured', language), 'gate_unconfigured')

  const question = query.azimuth_query_question
  const phrase = query.transcript_segment_id ? await service_azimuth_query.find_phrase(vault, room.room_id, query.transcript_segment_id) : null
  const translated = phrase?.translations.find((row) => /^fr/i.test(row.translation_language)) ?? phrase?.translations.find((row) => /^en/i.test(row.translation_language))
  const translation = language === 'ar' && translated ? translated.translation_text : null
  const asked = [question, translation ?? ''].join(' ')

  const views = await azimuth_catalog_read({ user_id: query.user_id, scope: { vault, room, database } })
  const granted = new Set(views.map((view) => view.view_id))
  const matched = (await azimuth_catalog_approved(database)).filter((view) => ai_router_term_match(asked, view.terms))
  const blocked = matched.find((view) => !granted.has(view.view_id))
  if (blocked && matched.every((view) => !granted.has(view.view_id))) {
    view_title = azimuth_view_title(blocked.title, language)
    return await refuse('no_grant', azimuth_refusal_text('no_grant', language, { view_title }), 'no_grant', { view_id: blocked.view_id })
  }
  if (!views.length) return await refuse('no_view', azimuth_refusal_text('no_view', language), 'no_view')

  const allowed = azimuth_numbers(question, translation ?? '')
  const planner_settings = ai_profile_settings('azimuth_planner')
  const planner_started = Date.now()
  const planner_call = async () => {
    if (left() < azimuth_min_call_ms) return null
    const timeout_ms = Math.max(azimuth_min_call_ms, Math.min(planner_settings.timeout_ms, left() - 2 * azimuth_gate_min_ms))
    return await agent_azimuth_planner(
      { question, translation, language, today: new Date().toLocaleDateString('en-CA'), views },
      { model: runtime.model, timeout_ms },
    )
  }
  const planned = runtime.slots ? await runtime.slots.run(ai_profile.azimuth_planner.priority, planner_call) : await planner_call()
  if (!planned) return await not_sure('model_timeout')
  usages.push({
    profile: 'azimuth_planner',
    model: azimuth_model_name(runtime),
    tokens_in: planned.success ? planned.tokens_in : 0,
    tokens_out: planned.success ? planned.tokens_out : 0,
    latency_ms: Date.now() - planner_started,
    outcome: planned.success ? (planned.data.refusal ?? 'plan') : planned.reason,
  })
  if (!planned.success) {
    console.error('Azimuth planner failed', room.room_uid, query.azimuth_query_uid, planned.reason, ai_error_name(planned.error))
    return await not_sure(`model_${planned.reason}`)
  }
  const draft = planned.data
  if (draft.refusal === 'no_view') return await refuse('no_view', azimuth_refusal_text('no_view', language), 'no_view')
  const view = views.find((entry) => entry.view_id === draft.view_id)
  if (draft.refusal === 'not_sure' || !view || !draft.columns.length) {
    const reason = azimuth_model_reason(draft.reason, allowed) ?? azimuth_not_sure_reason(draft.refusal ? 'unclear' : 'plan_invalid', language)
    return await refuse('not_sure', azimuth_refusal_text('not_sure', language, { reason }), draft.refusal ? 'not_sure' : 'plan_invalid')
  }
  plan = {
    view_id: view.view_id,
    columns: draft.columns,
    filters: draft.filters,
    order_by: draft.order_by,
    limit: draft.limit,
    purpose: draft.purpose.trim().length >= 3 ? draft.purpose.trim() : 'Answer a question asked in a meeting',
  }
  view_title = azimuth_view_title(view.title, language)

  const gate_refusal = (refusal: type_azimuth_refusal | null, reason: string | null, ids: azimuth_ids) => {
    if (refusal === 'gate_unconfigured') return refuse('gate_unconfigured', azimuth_refusal_text('gate_unconfigured', language), 'gate_unconfigured', ids)
    if (refusal === 'no_view') return refuse('no_view', azimuth_refusal_text('no_view', language), 'no_view', ids)
    if (refusal === 'no_grant') return refuse('no_grant', azimuth_refusal_text('no_grant', language, { view_title }), 'no_grant', ids)
    if (refusal === 'cap') {
      const hint = view.columns.filter((column) => column.filterable && !column.masked).map((column) => column.name)
      const timeout = reason === 'timeout'
      return refuse('cap', azimuth_refusal_text('cap', language, { cap: Number(reason) || azimuth_row_cap, timeout, hint }), timeout ? 'cap_timeout' : 'cap', ids)
    }
    if (refusal === 'pack_block') return refuse('pack_block', azimuth_refusal_text('pack_block', language, { clause_id: reason ?? '' }), 'pack_block', ids)
    const code = azimuth_gate_not_sure(reason)
    return not_sure(code, code, ids)
  }

  const caller = { tenant_id: query.tenant_id, room_uid: room.room_uid, user_id: query.user_id }
  let proposal: Awaited<ReturnType<typeof azimuth_query_propose>>
  try {
    proposal = await azimuth_query_propose(gate, caller, plan, gate_signal())
  } catch (error) {
    console.error('Azimuth gate failed', room.room_uid, query.azimuth_query_uid, 'propose', ai_error_name(error))
    return await not_sure(ai_failure_reason(error) === 'timeout' ? 'timeout' : 'source_error', 'gate_error', { view_id: view.view_id })
  }
  if (!proposal.accepted || !proposal.query_id) return await gate_refusal(proposal.refusal, proposal.reason, { view_id: proposal.view_id ?? view.view_id })

  const ids = { view_id: view.view_id, grant_id: proposal.grant_id, query_id: proposal.query_id }
  let result: Awaited<ReturnType<typeof azimuth_query_execute_gated>>
  try {
    result = await azimuth_query_execute_gated(gate, caller, proposal.query_id, gate_signal())
  } catch (error) {
    console.error('Azimuth gate failed', room.room_uid, query.azimuth_query_uid, 'execute', ai_error_name(error))
    return await not_sure(ai_failure_reason(error) === 'timeout' ? 'timeout' : 'source_error', 'gate_error', ids)
  }
  if (!result.executed) return await gate_refusal(result.refusal, result.reason, ids)

  const source_line = azimuth_source_line(view_title, result.row_count, result.truncated, language)
  const base = { ...ids, row_count: result.row_count, masked_columns: result.masked_columns, refusal: null }
  if (result.row_count === 0) return await finish({ ...base, answer: azimuth_compose(azimuth_no_rows(draft.filters, language), source_line) }, 'no_rows')

  const figures = azimuth_numbers(question, translation ?? '', ...draft.filters.flatMap((filter) => filter.value))
  const speaker_settings = ai_profile_settings('azimuth_speaker')
  const speaker_started = Date.now()
  const speaker_call = async () => {
    if (left() < azimuth_min_call_ms) return null
    const timeout_ms = Math.max(azimuth_min_call_ms, Math.min(speaker_settings.timeout_ms, left() - 200))
    return await agent_azimuth_speaker(
      { question, language, view_title: view_title!, grain: view.grain, columns: result.columns, rows: result.rows, truncated: result.truncated },
      { model: runtime.model, timeout_ms },
    )
  }
  const spoken = runtime.slots ? await runtime.slots.run(ai_profile.azimuth_speaker.priority, speaker_call) : await speaker_call()
  let body: string | null = null
  if (spoken) {
    let speaker_outcome: string = spoken.success ? 'spoken' : spoken.reason
    if (spoken.success) {
      const checked = azimuth_figure_check(spoken.data.text, result.rows.slice(0, azimuth_speaker_rows_max), result.columns, figures)
      if (checked.ok) body = azimuth_fill(spoken.data.text, result.rows, result.columns, language)
      else speaker_outcome = `rejected_${checked.reason}`
    } else {
      console.error('Azimuth speaker failed', room.room_uid, query.azimuth_query_uid, spoken.reason, ai_error_name(spoken.error))
    }
    usages.push({
      profile: 'azimuth_speaker',
      model: azimuth_model_name(runtime),
      tokens_in: spoken.success ? spoken.tokens_in : 0,
      tokens_out: spoken.success ? spoken.tokens_out : 0,
      latency_ms: Date.now() - speaker_started,
      outcome: speaker_outcome,
    })
  }
  const outcome = body === null ? 'answered_template' : 'answered'
  return await finish({ ...base, answer: azimuth_compose(body ?? azimuth_template(view_title, result.rows, result.columns, language), source_line) }, outcome)
}

export async function azimuth_fail(vault: room_vault, query: AzimuthQuery, room: Room): Promise<type_azimuth_reply | null> {
  const language = azimuth_query_language(query)
  const answer: type_azimuth_answer = {
    question_id: query.azimuth_query_uid,
    answer: azimuth_refusal_text('not_sure', language, { reason: azimuth_not_sure_reason('model_error', language) }),
    view_id: null,
    grant_id: null,
    query_id: null,
    row_count: 0,
    masked_columns: [],
    span: 'none',
    refusal: 'not_sure',
  }
  const saved = await service_azimuth_query.update(vault, query, room, {
    status: 'failed',
    outcome: 'error',
    plan: null,
    answer,
    duration_ms: Date.now() - query.created_at.getTime(),
    usages: [],
  })
  if (!saved) return null
  ai_metrics.azimuth_answer('error', Date.now() - query.created_at.getTime())
  return { ...answer, view_title: null, status: 'failed', outcome: 'error' }
}
