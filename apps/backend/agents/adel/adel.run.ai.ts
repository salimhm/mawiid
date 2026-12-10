import type { RedisClient } from 'bun'
import type { LanguageModel } from 'ai'
import type { create_database_client } from '@db/client.db'
import type { AdelFlag } from '@db/generated/tenant/client.ts'
import { lib_error } from '@lib/error.lib'
import { lib_tenant_id } from '@lib/tenant.lib'
import type { type_room_event_adel_flag } from '@contracts/room'
import { service_room_route } from '@module/main/participants/room-route.service'
import { service_vault_migration } from '@module/main/vault/vault-migration.service'
import type { room_vault } from '@module/main/participants/room.service'
import type { anis_meeting_scope } from '@module/tenant/anis/anis-meeting.service'
import { ai_audit_append } from '@ai/audit.ai'
import { ai_error_name } from '@ai/log.ai'
import { ai_profile } from '@ai/profile.ai'
import type { ai_slots } from '@ai/slots.ai'
import { ai_model_id } from '@agents/registery'
import { adel_statement, type type_adel_flag } from '@agents/constant/types'
import { adel_detect_run, type adel_hit } from '@agents/adel/detect/detect.ai'
import { adel_flag_by_rules, adel_flag_check, adel_flag_drafts, type adel_flag_draft } from '@agents/adel/flag/flag.ai'
import { adel_phrase_masked, agent_adel_explainer } from '@agents/adel/explainer/adel-explainer.agent'
import type { adel_pack_loaded } from '@agents/adel/pack/pack.ai'

// Adel on new phrases of one room (guideline §6.2 flow, architecture §9.1 step 4):
//   1. the detectors scan the phrases: no hit, no model call;
//   2. each hit with a candidate clause goes to the Explainer (Qwen3), within a model slot;
//   3. the clause check keeps the flag only with a real clause_id, else it is dropped and audited;
//   4. if the model is off, busy past its timeout or fails, code writes the same flag with the
//      default note (source "rules"), so Adel keeps watching when Qwen3 is down;
//   5. the flag is saved with its audit row (and ai_usage for a model call), then returned for
//      the host and the moderators.

export type adel_run_options = {
  packs: readonly adel_pack_loaded[]
  // false: rules only (LOCAL_LLM_* not set). The detectors and the flags still run.
  use_model: boolean
  model?: LanguageModel
  model_id?: string
  slots?: ai_slots
  timeout_ms?: number
}

export type adel_flag_sent = type_room_event_adel_flag

export type adel_run_result = {
  room_uid: string
  flags: adel_flag_sent[]
  // Who receives the flags: the host and the moderators (guideline §8.5).
  recipient_user_ids: number[]
  dropped: number
  skipped: number
}

export function adel_flag_view(room_uid: string, flag: AdelFlag): adel_flag_sent {
  return {
    type: 'adel.flag',
    room_uid,
    detector_id: flag.adel_flag_detector_id,
    created_at: flag.created_at.toISOString(),
    flag_id: flag.adel_flag_uid,
    pack_id: flag.adel_flag_pack_id,
    pack_version: flag.adel_flag_pack_version,
    clause_id: flag.adel_flag_clause_id,
    severity: flag.adel_flag_severity as type_adel_flag['severity'],
    evidence: { span_ids: Array.isArray(flag.adel_flag_span_ids) ? flag.adel_flag_span_ids.map(String) : [flag.adel_flag_span_id] },
    statement: adel_statement,
    note: flag.adel_flag_note,
    certification: false,
  }
}

export async function adel_recipients(vault: room_vault, room_id: number) {
  const members = await vault.roomMember.findMany({
    where: { room_id, deleted_at: null, room_member_status: 'active', room_member_role: { in: ['host', 'moderator'] } },
    select: { user_id: true },
  })
  return [...new Set(members.map((member) => member.user_id))]
}

function adel_unique_taken(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002'
}

type adel_decision = {
  draft: adel_flag_draft
  flag: type_adel_flag | null
  source: 'model' | 'rules'
  outcome: string
  dropped_reason?: string
  usage?: { tokens_in: number; tokens_out: number; latency_ms: number }
}

// One draft: the Explainer if the model is on, the rules otherwise or when the model fails.
async function adel_decide(
  draft: adel_flag_draft,
  phrase: { text: string; language: string; hits: adel_hit[] },
  scope: anis_meeting_scope,
  meeting_span_ids: ReadonlySet<string>,
  options: adel_run_options,
): Promise<adel_decision> {
  if (!options.use_model) return { draft, flag: adel_flag_by_rules(draft), source: 'rules', outcome: 'rules_only' }
  const call = () =>
    agent_adel_explainer(
      draft,
      { text_masked: adel_phrase_masked(phrase.text, phrase.hits), language: phrase.language },
      { user_id: null, scope, adel_packs: options.packs },
      { model: options.model, timeout_ms: options.timeout_ms },
    )
  const started = Date.now()
  const result = options.slots ? await options.slots.run(ai_profile.adel_explainer.priority, call) : await call()
  const latency_ms = Date.now() - started
  if (!result.success) {
    if (result.reason !== 'no_clauses') console.error('Adel Explainer failed', scope.room.room_uid, draft.detector_id, result.reason, ai_error_name(result.error))
    // The model gave no answer: the rules keep the watch going (architecture §2: pipes, not prompts).
    return { draft, flag: adel_flag_by_rules(draft), source: 'rules', outcome: `model_${result.reason}`, usage: { tokens_in: 0, tokens_out: 0, latency_ms } }
  }
  const usage = { tokens_in: result.tokens_in, tokens_out: result.tokens_out, latency_ms }
  const checked = adel_flag_check(result.data, draft, options.packs, meeting_span_ids)
  // The model answered without a real clause: the flag is dropped (architecture §5.2).
  if (!checked.kept) return { draft, flag: null, source: 'model', outcome: 'dropped', dropped_reason: checked.reason, usage }
  return { draft, flag: checked.flag, source: 'model', outcome: 'flagged', usage }
}

// One audit row about the packs for a room, with ids only: which packs were loaded, or why
// none was (a failed signature is a hard stop, audited; architecture §7).
export async function adel_room_audit(
  room_uid: string,
  database: ReturnType<typeof create_database_client>,
  redis: RedisClient,
  action: 'adel.pack.loaded' | 'adel.pack.refused',
  metadata: Record<string, unknown>,
) {
  let vault: room_vault
  try {
    vault = await service_room_route.find(room_uid, database, redis)
  } catch (error) {
    if (error === lib_error.room_not_found) return false
    throw error
  }
  return await service_vault_migration.run(room_uid, database, async () => {
    const room = await vault.room.findFirst({ where: { room_uid } })
    if (!room) return false
    await ai_audit_append(vault, { room_id: room.room_id, room_uid, user_id: null, agent: 'adel', action, metadata })
    return true
  })
}

export async function adel_room_run(
  room_uid: string,
  segment_ids: readonly string[],
  database: ReturnType<typeof create_database_client>,
  redis: RedisClient,
  options: adel_run_options,
): Promise<adel_run_result | null> {
  if (!segment_ids.length) return null
  let vault: room_vault
  try {
    vault = await service_room_route.find(room_uid, database, redis)
  } catch (error) {
    if (error === lib_error.room_not_found) return null
    throw error
  }
  return await service_vault_migration.run(room_uid, database, async () => {
    const room = await vault.room.findFirst({ where: { room_uid } })
    if (!room) return null
    const ids = [...new Set(segment_ids)]
    const spans = await vault.transcript.findMany({
      where: { room_id: room.room_id, transcript_segment_id: { in: ids }, deleted_at: null },
      select: { transcript_segment_id: true, transcript_text: true, transcript_language: true },
    })
    const hits = adel_detect_run(spans.map((span) => ({ span_id: span.transcript_segment_id, text: span.transcript_text, language: span.transcript_language })))
    // At-least-once delivery: a phrase and detector already flagged is not flagged again.
    const done = await vault.adelFlag.findMany({
      where: { room_id: room.room_id, adel_flag_span_id: { in: ids } },
      select: { adel_flag_span_id: true, adel_flag_detector_id: true },
    })
    const seen = new Set(done.map((flag) => `${flag.adel_flag_span_id}\n${flag.adel_flag_detector_id}`))
    const all_drafts = adel_flag_drafts(hits, options.packs)
    const drafts = all_drafts.filter((draft) => !seen.has(`${draft.span_id}\n${draft.detector_id}`))
    const result: adel_run_result = { room_uid, flags: [], recipient_user_ids: [], dropped: 0, skipped: all_drafts.length - drafts.length }
    if (!drafts.length) return result

    const by_span = new Map(spans.map((span) => [span.transcript_segment_id, span]))
    const meeting_span_ids = new Set(spans.map((span) => span.transcript_segment_id))
    const tenant_id = lib_tenant_id()
    const scope = { vault, room, database }
    for (const draft of drafts) {
      const span = by_span.get(draft.span_id)!
      const decision = await adel_decide(
        draft,
        { text: span.transcript_text, language: span.transcript_language, hits: hits.filter((hit) => hit.span_id === draft.span_id) },
        scope,
        meeting_span_ids,
        options,
      )
      try {
        const saved = await vault.$transaction(async (transaction) => {
          if (decision.usage)
            // Counts and timing only, never the prompt body (red line 11).
            await transaction.aiUsage.create({
              data: {
                tenant_id,
                room_id: room.room_id,
                user_id: null,
                ai_usage_agent: 'adel',
                ai_usage_profile: 'adel_explainer',
                ai_usage_model: options.model_id ?? ai_model_id(),
                ai_usage_tokens_in: decision.usage.tokens_in,
                ai_usage_tokens_out: decision.usage.tokens_out,
                ai_usage_latency_ms: decision.usage.latency_ms,
                ai_usage_outcome: decision.outcome,
              },
            })
          if (!decision.flag) {
            await ai_audit_append(transaction, {
              room_id: room.room_id,
              room_uid,
              user_id: null,
              agent: 'adel',
              action: 'adel.flag.dropped',
              metadata: { detector_id: draft.detector_id, span_id: draft.span_id, reason: decision.dropped_reason },
            })
            return null
          }
          const flag = decision.flag
          const row = await transaction.adelFlag.create({
            data: {
              adel_flag_uid: flag.flag_id,
              room_id: room.room_id,
              tenant_id,
              adel_flag_pack_id: flag.pack_id,
              adel_flag_pack_version: flag.pack_version,
              adel_flag_clause_id: flag.clause_id,
              adel_flag_severity: flag.severity,
              adel_flag_detector_id: draft.detector_id,
              adel_flag_span_id: draft.span_id,
              adel_flag_span_ids: flag.evidence.span_ids,
              adel_flag_note: flag.note,
              adel_flag_source: decision.source,
            },
          })
          // Ids only: the note and the phrase stay out of the audit.
          await ai_audit_append(transaction, {
            room_id: room.room_id,
            room_uid,
            user_id: null,
            agent: 'adel',
            action: 'adel.flag',
            metadata: {
              flag_id: flag.flag_id,
              pack_id: flag.pack_id,
              pack_version: flag.pack_version,
              clause_id: flag.clause_id,
              severity: flag.severity,
              detector_id: draft.detector_id,
              source: decision.source,
              outcome: decision.outcome,
              span_ids: flag.evidence.span_ids.length,
            },
          })
          return row
        })
        if (saved) result.flags.push(adel_flag_view(room_uid, saved))
        else result.dropped++
      } catch (error) {
        // Another pass flagged this phrase and detector first.
        if (adel_unique_taken(error)) result.skipped++
        else throw error
      }
    }
    if (result.flags.length) result.recipient_user_ids = await adel_recipients(vault, room.room_id)
    return result
  })
}
