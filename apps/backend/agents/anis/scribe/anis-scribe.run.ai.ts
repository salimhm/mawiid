import type { RedisClient } from 'bun'
import type { LanguageModel } from 'ai'
import type { create_database_client } from '@db/client.db'
import { lib_error } from '@lib/error.lib'
import { lib_tenant_id } from '@lib/tenant.lib'
import type { type_anis_recap } from '@contracts/room'
import { service_room_route } from '@module/main/participants/room-route.service'
import { service_vault_migration } from '@module/main/vault/vault-migration.service'
import { service_anis } from '@module/tenant/anis/anis.service'
import { service_anis_meeting } from '@module/tenant/anis/anis-meeting.service'
import { ai_model_id } from '@agents/registery'
import { clerk_agent_question, clerk_normalize } from '@agents/anis/clerk/clerk.ai'
import { clerk_room } from '@agents/anis/clerk/clerk-room.ai'
import { agent_anis_scribe, type scribe_chunk_input } from '@agents/anis/scribe/anis-scribe.agent'
import { ai_audit_append } from '@ai/audit.ai'
import { ai_profile, ai_profile_settings } from '@ai/profile.ai'
import { ai_error_name } from '@ai/log.ai'
import type { ai_slots } from '@ai/slots.ai'

// 10-minute chunks, merged afterwards (guideline §6.1, §11.2 challenge 3).
export const scribe_chunk_seconds = 10 * 60
const scribe_chunk_spans_max = 400
const scribe_span_text_max = 500
// Two chunks at a time: of the three model slots, one stays free for a live question.
export const scribe_chunk_parallel = 2
const scribe_min_call_ms = 1_000

export type anis_scribe_outcome =
  | { status: 'draft'; room_uid: string; host_user_id: number; recap_draft_version: number; dropped: number; chunks: number }
  | { status: 'exists' | 'empty' | 'no_room' }
  | { status: 'failed'; reason: 'timeout' | 'invalid' | 'error' }

// Darija and Arabic: give the model the saved French or English translation when there is one,
// and keep the original span_id (guideline §11.2, challenge 4).
function scribe_text(row: { transcript_language: string; transcript_text: string; translations: { translation_language: string; translation_text: string }[] }) {
  if (row.transcript_language.startsWith('ar')) {
    const translation =
      row.translations.find((entry) => entry.translation_language.startsWith('fr')) ??
      row.translations.find((entry) => entry.translation_language.startsWith('en'))
    if (translation) return translation.translation_text
  }
  return row.transcript_text
}

// Drafts the recap of a sealed meeting: chunk by chunk with the model, then a merge in code with
// every citation checked. Saves a draft (never published) and its action proposals. Safe to
// call again: a room with a recap is skipped.
export async function anis_scribe_draft(
  room_uid: string,
  database: ReturnType<typeof create_database_client>,
  redis: RedisClient,
  options: { model?: LanguageModel; model_id?: string; timeout_ms?: number; slots?: ai_slots } = {},
): Promise<anis_scribe_outcome> {
  let vault: Awaited<ReturnType<typeof service_room_route.find>>
  try {
    vault = await service_room_route.find(room_uid, database, redis)
  } catch (error) {
    if (error === lib_error.room_not_found) return { status: 'no_room' }
    throw error
  }
  const tenant_id = lib_tenant_id()
  // The Clerk's last word on coverage, for uncovered_goals.
  await clerk_room.run(room_uid, database, redis).catch((error) => console.error('Clerk before Scribe failed', room_uid, ai_error_name(error)))

  return await service_vault_migration.run(room_uid, database, async () => {
    const room = await vault.room.findFirst({ where: { room_uid, deleted_at: null } })
    if (!room) return { status: 'no_room' as const }
    if (await vault.recapDraft.findFirst({ where: { room_id: room.room_id } })) return { status: 'exists' as const }
    const scope = { vault, room, database }

    const rows = await vault.transcript.findMany({
      where: { room_id: room.room_id, deleted_at: null },
      orderBy: [{ created_at: 'asc' }, { transcript_started_ms: 'asc' }],
      select: {
        transcript_segment_id: true,
        user_id: true,
        transcript_language: true,
        transcript_text: true,
        transcript_started_ms: true,
        created_at: true,
        translations: { where: { deleted_at: null }, select: { translation_language: true, translation_text: true } },
      },
    })
    const asked = await service_anis.asked_phrases(vault, room.room_id)
    const spoken = rows.filter((row) => !clerk_agent_question(row.transcript_text) && !asked.has(`${row.user_id}:${row.transcript_segment_id}`))
    if (!spoken.length) return { status: 'empty' as const }

    const [brief, roster] = await Promise.all([service_anis_meeting.brief(scope), service_anis_meeting.roster(scope)])
    const roster_ids = new Set(roster.people.map((person) => person.user_id))
    const goals = (brief?.items ?? []).map((item) => ({ goal_id: item.room_agenda_item_key, title: item.room_agenda_item_title }))
    const people = roster.people.map((person) => ({ user_id: person.user_id, name: person.display_name }))

    const started = room.room_started_at?.getTime() ?? spoken[0]!.created_at.getTime()
    const chunks = new Map<number, scribe_chunk_input['spans']>()
    for (const row of spoken) {
      const index = Math.max(0, Math.floor((row.created_at.getTime() - started) / 1000 / scribe_chunk_seconds))
      const chunk = chunks.get(index) ?? []
      if (chunk.length < scribe_chunk_spans_max)
        chunk.push({ span_id: row.transcript_segment_id, user_id: row.user_id, text: scribe_text(row).slice(0, scribe_span_text_max) })
      chunks.set(index, chunk)
    }

    const recap: Omit<type_anis_recap, 'uncovered_goals' | 'contributors'> = { meeting_id: room_uid, tenant_id, summary: [], decisions: [], action_items: [] }
    const seen = new Set<string>()
    const fresh = (kind: string, text: string) => {
      const key = `${kind}:${clerk_normalize(text)}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    }
    const usage: { tokens_in: number; tokens_out: number; latency_ms: number }[] = []
    let dropped = 0
    // Whole lines left out because no phrase backs them: the host sees this count.
    let dropped_lines = 0

    // The chunks run side by side, at most scribe_chunk_parallel at a time, all within one
    // deadline (the profile's timeout covers the whole draft: recap within 60 s of the end).
    const order = [...chunks.keys()].sort((a, b) => a - b)
    const deadline = Date.now() + (options.timeout_ms ?? ai_profile_settings('anis_scribe').timeout_ms)
    const results = new Array<{ result: Awaited<ReturnType<typeof agent_anis_scribe>>; latency_ms: number }>(order.length)
    let next = 0
    const worker = async () => {
      while (next < order.length) {
        const position = next++
        const spans = chunks.get(order[position]!)!
        const call = () => {
          const begin = Date.now()
          const left_ms = Math.max(scribe_min_call_ms, deadline - begin)
          return agent_anis_scribe({ goals, people, spans }, { ...options, timeout_ms: left_ms }).then((result) => ({ result, latency_ms: Date.now() - begin }))
        }
        // Last in line: a person waiting for Voice goes first (guideline §5.5).
        results[position] = options.slots ? await options.slots.run(ai_profile.anis_scribe.priority, call) : await call()
      }
    }
    await Promise.all(Array.from({ length: Math.min(scribe_chunk_parallel, order.length) }, worker))

    const failed = results.find((entry) => !entry.result.success)
    if (failed && !failed.result.success) {
      // Ids, the reason and the error's name only (red line 11).
      console.error('Anis Scribe failed on a chunk', room_uid, failed.result.reason, ai_error_name(failed.result.error))
      for (const entry of results)
        await vault.aiUsage.create({
          data: {
            tenant_id,
            room_id: room.room_id,
            ai_usage_agent: 'anis',
            ai_usage_profile: 'anis_scribe',
            ai_usage_model: options.model_id ?? ai_model_id(),
            ai_usage_tokens_in: entry.result.success ? entry.result.tokens_in : 0,
            ai_usage_tokens_out: entry.result.success ? entry.result.tokens_out : 0,
            ai_usage_latency_ms: entry.latency_ms,
            ai_usage_outcome: entry.result.success ? 'discarded' : entry.result.reason,
          },
        })
      return { status: 'failed' as const, reason: failed.result.reason }
    }

    for (const [position, index] of order.entries()) {
      const spans = chunks.get(index)!
      const { result, latency_ms } = results[position]!
      if (!result.success) continue
      const valid = new Set(spans.map((span) => span.span_id))
      const cite = (ids: string[]) => {
        const kept = [...new Set(ids)].filter((id) => valid.has(id))
        dropped += new Set(ids).size - kept.length
        return kept
      }
      usage.push({ tokens_in: result.tokens_in, tokens_out: result.tokens_out, latency_ms })

      // Fails closed: a line without a phrase of this chunk behind it is not kept (check 6).
      for (const line of result.data.summary) {
        const span_ids = cite(line.span_ids)
        if (!span_ids.length) {
          dropped++
          dropped_lines++
        } else if (fresh('summary', line.text)) recap.summary.push({ text: line.text.trim(), span_ids })
      }
      for (const line of result.data.decisions) {
        const span_ids = cite(line.span_ids)
        if (!span_ids.length) {
          dropped++
          dropped_lines++
        } else if (fresh('decision', line.text)) recap.decisions.push({ text: line.text.trim(), span_ids, status: 'proposed' })
      }
      for (const line of result.data.action_items) {
        const span_ids = cite(line.span_ids)
        if (!span_ids.length) {
          dropped++
          dropped_lines++
          continue
        }
        if (!fresh('action', line.text)) continue
        // The owner must be on the roster, never a name the model made up.
        const owner = line.proposed_owner_user_id !== null && roster_ids.has(line.proposed_owner_user_id) ? line.proposed_owner_user_id : null
        if (line.proposed_owner_user_id !== null && owner === null) dropped++
        recap.action_items.push({
          key: `a${recap.action_items.length + 1}`,
          text: line.text.trim(),
          proposed_owner: owner,
          due: line.due?.trim() || null,
          status: 'proposed',
          span_ids,
        })
      }
    }

    // From code, not the model: the points the Clerk did not see covered, and who spoke.
    const uncovered_goals = (brief?.items ?? [])
      .filter((item) => item.room_agenda_item_state !== 'covered')
      .map((item) => ({ goal_id: item.room_agenda_item_key, title: item.room_agenda_item_title }))
    const speakers = [...new Set(spoken.map((row) => row.user_id))]
    const contributors = speakers.filter((user_id) => roster_ids.has(user_id)).map((user_id) => ({ speaker_label: `user_${user_id}`, roster_user_id: user_id }))
    const body: type_anis_recap = { ...recap, uncovered_goals, contributors, dropped_lines }

    const model_id = options.model_id ?? ai_model_id()
    const draft = await vault.$transaction(async (transaction) => {
      const saved = await transaction.recapDraft.create({ data: { tenant_id, room_id: room.room_id, recap_draft_body: body } })
      for (const item of body.action_items)
        await transaction.actionProposal.create({
          data: {
            tenant_id,
            room_id: room.room_id,
            recap_draft_id: saved.recap_draft_id,
            action_proposal_key: item.key,
            action_proposal_text: item.text,
            action_proposal_owner_user_id: item.proposed_owner,
            action_proposal_due: item.due,
            action_proposal_span_ids: item.span_ids,
          },
        })
      for (const entry of usage)
        await transaction.aiUsage.create({
          data: {
            tenant_id,
            room_id: room.room_id,
            ai_usage_agent: 'anis',
            ai_usage_profile: 'anis_scribe',
            ai_usage_model: model_id,
            ai_usage_tokens_in: entry.tokens_in,
            ai_usage_tokens_out: entry.tokens_out,
            ai_usage_latency_ms: entry.latency_ms,
            ai_usage_outcome: 'drafted',
          },
        })
      // Counts only: the recap is meeting content.
      await ai_audit_append(transaction, {
        room_id: room.room_id,
        room_uid,
        user_id: null,
        agent: 'anis',
        action: 'anis.recap.draft',
        metadata: {
          chunks: chunks.size,
          dropped,
          summary: body.summary.length,
          decisions: body.decisions.length,
          action_items: body.action_items.length,
        },
      })
      return saved
    })

    const host = await vault.roomMember.findFirst({
      where: { room_id: room.room_id, room_member_role: 'host', deleted_at: null },
      select: { user_id: true },
    })
    return {
      status: 'draft' as const,
      room_uid,
      host_user_id: host?.user_id ?? room.user_id,
      recap_draft_version: draft.recap_draft_version,
      dropped,
      chunks: chunks.size,
    }
  })
}
