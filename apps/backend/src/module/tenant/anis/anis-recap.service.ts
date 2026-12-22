import type { RedisClient } from 'bun'
import type { Static } from 'elysia'
import type { create_database_client } from '@db/client.db'
import type { RecapDraft, Room } from '@db/generated/tenant/client.ts'
import type { lib_dto_payload } from '@lib/dto.lib'
import { lib_error } from '@lib/error.lib'
import type { type_anis_recap } from '@contracts/room'
import { service_room, type room_vault } from '@module/main/participants/room.service'
import { ai_audit_append } from '@ai/audit.ai'
import { service_vault_migration } from '@module/main/vault/vault-migration.service'
import { lib_livekit_broadcast, lib_livekit_identity } from '@lib/livekit.lib'
import { room_topic, type type_room_event_anis_recap } from '@contracts/room'
import type { dto_anis } from '@module/tenant/anis/anis.dto'

type recap_view = Static<(typeof dto_anis.recap_find.response)[200]>['data']

// Names for the user ids a recap mentions (owners, contributors), from the main database.
async function recap_people(
  database: ReturnType<typeof create_database_client>,
  recap: Pick<type_anis_recap, 'contributors'> & { action_items: { proposed_owner: number | null }[] } | null,
) {
  if (!recap) return {}
  const ids = [...new Set([...recap.action_items.map((item) => item.proposed_owner), ...recap.contributors.map((entry) => entry.roster_user_id)])].filter(
    (id): id is number => id !== null,
  )
  if (!ids.length || !database.main_db?.user) return {}
  const users = await database.main_db.user.findMany({
    where: { user_id: { in: ids } },
    select: { user_id: true, user_first_name: true, user_last_name: true },
  })
  return Object.fromEntries(users.map((user) => [String(user.user_id), `${user.user_first_name} ${user.user_last_name}`.trim()]))
}

// "Recap ready" to the members (guideline §6.1, §8.5) once the host has decided: ids and status
// only, the recap itself comes over HTTP. The room has usually ended, so this often reaches
// nobody; the end page also checks GET /anis/recap while the host reviews.
export async function anis_recap_notify_members(vault: room_vault, room: Room, event: type_room_event_anis_recap) {
  const members = await vault.roomMember.findMany({ where: { room_id: room.room_id, deleted_at: null }, select: { user_id: true } })
  if (!members.length) return false
  try {
    await lib_livekit_broadcast(room.room_uid, room_topic.anis, event, members.map((member) => lib_livekit_identity(member.user_id)))
    return true
  } catch {
    return false
  }
}

export const service_anis_recap = {
  view(room: Room, draft: RecapDraft | null, role: string): Omit<recap_view, 'people'> {
    const host = role === 'host'
    if (!draft)
      return {
        room_uid: room.room_uid,
        // Scribe drafts once the room is closed and its transcript sealed.
        status: room.room_status === 'closed' ? 'pending' : 'none',
        recap_draft_version: null,
        can_confirm: false,
        recap: null,
        confirmed_at: null,
      }
    // Red line 6: before the host confirms, only the host sees what Anis proposed.
    const visible = host || draft.recap_draft_status === 'confirmed'
    return {
      room_uid: room.room_uid,
      status: draft.recap_draft_status,
      recap_draft_version: draft.recap_draft_version,
      can_confirm: host && draft.recap_draft_status === 'draft',
      recap: visible && draft.recap_draft_status !== 'discarded' ? (draft.recap_draft_body as type_anis_recap) : null,
      confirmed_at: draft.confirmed_at,
    }
  },

  async find(
    query: Static<typeof dto_anis.recap_find.query>,
    payload: lib_dto_payload,
    database: ReturnType<typeof create_database_client>,
    redis: RedisClient,
  ): Promise<Static<(typeof dto_anis.recap_find.response)[200]>> {
    const { vault, room, member } = await service_room.authorize(query.room_uid, payload, database, redis)
    const draft = await service_vault_migration.run(room.room_uid, database, () => vault.recapDraft.findFirst({ where: { room_id: room.room_id } }))
    const view = service_anis_recap.view(room, draft, member.room_member_role)
    return { data: { ...view, people: await recap_people(database, view.recap) } }
  },

  // The person's edits, held to the same rules as Scribe: span_ids of this meeting only,
  // owners from the room's members only.
  async apply_edits(vault: room_vault, room: Room, recap: type_anis_recap, body: Static<typeof dto_anis.recap_confirm.body>) {
    const [spans, members] = await Promise.all([
      vault.transcript.findMany({ where: { room_id: room.room_id, deleted_at: null }, select: { transcript_segment_id: true } }),
      vault.roomMember.findMany({ where: { room_id: room.room_id, deleted_at: null }, select: { user_id: true } }),
    ])
    const span_ids = new Set(spans.map((span) => span.transcript_segment_id))
    const member_ids = new Set(members.map((member) => member.user_id))
    // A line with no phrase of this meeting behind it is refused, as it is when Scribe drafts
    // (red line: a decision without span_ids is not a decision).
    const cite = (ids: string[]) => {
      const kept = [...new Set(ids)].filter((id) => span_ids.has(id))
      if (!kept.length) throw lib_error.recap_unbacked_line
      return kept
    }
    const next: type_anis_recap = { ...recap }
    if (body.summary) next.summary = body.summary.map((line) => ({ text: line.text.trim(), span_ids: cite(line.span_ids) }))
    if (body.decisions) next.decisions = body.decisions.map((line) => ({ text: line.text.trim(), span_ids: cite(line.span_ids), status: 'proposed' }))
    if (body.action_items) {
      const original = new Map(recap.action_items.map((item) => [item.key, item]))
      next.action_items = body.action_items.map((item) => {
        // Only Scribe's items, which carry their spans; the host keeps, edits or drops them.
        const source = original.get(item.key)
        if (!source?.span_ids.length) throw lib_error.recap_unbacked_line
        return {
          key: item.key,
          text: item.text.trim(),
          proposed_owner: item.proposed_owner !== null && member_ids.has(item.proposed_owner) ? item.proposed_owner : null,
          due: item.due?.trim() || null,
          status: item.keep ? 'proposed' : 'discarded',
          span_ids: source.span_ids,
        }
      })
    }
    return next
  },

  // The recap as Markdown, to paste or save. Only once the host has confirmed it (red line:
  // the host confirms before export), for room members, and audited with counts only.
  async export(
    query: Static<typeof dto_anis.recap_export.query>,
    payload: lib_dto_payload,
    database: ReturnType<typeof create_database_client>,
    redis: RedisClient,
  ): Promise<Static<(typeof dto_anis.recap_export.response)[200]>> {
    const { vault, room } = await service_room.authorize(query.room_uid, payload, database, redis)
    const draft = await service_vault_migration.run(room.room_uid, database, () => vault.recapDraft.findFirst({ where: { room_id: room.room_id } }))
    if (!draft) throw lib_error.not_found
    if (draft.recap_draft_status !== 'confirmed') throw lib_error.recap_not_confirmed
    const recap = draft.recap_draft_body as type_anis_recap
    const people = await recap_people(database, recap)
    const markdown = service_anis_recap.markdown(room, recap, people, draft.confirmed_at)
    await vault.$transaction((transaction) =>
      ai_audit_append(transaction, {
        room_id: room.room_id,
        room_uid: room.room_uid,
        user_id: payload.user_id,
        agent: 'anis',
        action: 'anis.recap.export',
        metadata: { recap_draft_version: draft.recap_draft_version, format: 'markdown' },
      }),
    )
    return { data: { file_name: `recap-${room.room_uid}.md`, markdown } }
  },

  markdown(room: Room, recap: type_anis_recap, people: Record<string, string>, confirmed_at: Date | null) {
    const name = (id: number | null) => (id === null ? null : people[String(id)] ?? `user ${id}`)
    const section = (title: string, lines: string[]) => (lines.length ? [`## ${title}`, '', ...lines, ''] : [])
    const kept = recap.action_items.filter((item) => item.status === 'confirmed')
    return [
      `# ${room.room_title || 'Meeting'}: recap`,
      '',
      `Drafted by Anis, confirmed by the host${confirmed_at ? ` on ${confirmed_at.toISOString().slice(0, 10)}` : ''}.`,
      '',
      ...section('Summary', recap.summary.map((line) => `- ${line.text}`)),
      ...section('Decisions', recap.decisions.map((line) => `- ${line.text}`)),
      ...section(
        'Action items',
        kept.map((item) => `- [ ] ${item.text}${name(item.proposed_owner) ? ` (${name(item.proposed_owner)})` : ''}${item.due ? `, due ${item.due}` : ''}`),
      ),
      ...section('Goals not covered', recap.uncovered_goals.map((goal) => `- ${goal.title}`)),
      ...section('Contributors', recap.contributors.map((entry) => `- ${name(entry.roster_user_id)}`)),
    ].join('\n')
  },

  async confirm(
    body: Static<typeof dto_anis.recap_confirm.body>,
    payload: lib_dto_payload,
    database: ReturnType<typeof create_database_client>,
    redis: RedisClient,
  ): Promise<Static<(typeof dto_anis.recap_confirm.response)[200]>> {
    const { vault, room, member } = await service_room.authorize(body.room_uid, payload, database, redis)
    if (member.room_member_role !== 'host') throw lib_error.forbidden
    const draft = await service_vault_migration.run(room.room_uid, database, () => vault.recapDraft.findFirst({ where: { room_id: room.room_id } }))
    if (!draft) throw lib_error.not_found
    if (draft.recap_draft_status !== 'draft' || draft.recap_draft_version !== body.recap_draft_version) throw lib_error.recap_changed

    const confirming = body.decision === 'confirm'
    let recap = draft.recap_draft_body as type_anis_recap
    if (confirming) recap = await service_anis_recap.apply_edits(vault, room, recap, body)
    const kept = new Set(confirming ? recap.action_items.filter((item) => item.status !== 'discarded').map((item) => item.key) : [])
    if (confirming) recap = { ...recap, action_items: recap.action_items.map((item) => ({ ...item, status: kept.has(item.key) ? 'confirmed' : 'discarded' })) }
    const now = new Date()

    const saved = await vault.$transaction(async (transaction) => {
      const { count } = await transaction.recapDraft.updateMany({
        where: { recap_draft_id: draft.recap_draft_id, recap_draft_status: 'draft', recap_draft_version: body.recap_draft_version },
        data: {
          recap_draft_status: confirming ? 'confirmed' : 'discarded',
          recap_draft_version: { increment: 1 },
          recap_draft_body: recap,
          confirmed_by: payload.user_id,
          confirmed_at: now,
          updated_at: now,
        },
      })
      if (count === 0) throw lib_error.recap_changed
      for (const item of recap.action_items) {
        await transaction.actionProposal.updateMany({
          where: { recap_draft_id: draft.recap_draft_id, action_proposal_key: item.key },
          data: {
            action_proposal_text: item.text,
            action_proposal_owner_user_id: item.proposed_owner,
            action_proposal_due: item.due,
            action_proposal_status: kept.has(item.key) ? 'confirmed' : 'discarded',
            updated_at: now,
          },
        })
      }
      if (!confirming)
        await transaction.actionProposal.updateMany({ where: { recap_draft_id: draft.recap_draft_id }, data: { action_proposal_status: 'discarded', updated_at: now } })
      await ai_audit_append(transaction, {
        room_id: room.room_id,
        room_uid: room.room_uid,
        user_id: payload.user_id,
        agent: 'anis',
        action: confirming ? 'anis.recap.confirm' : 'anis.recap.discard',
        metadata: {
          recap_draft_version: body.recap_draft_version + 1,
          edited: Boolean(body.summary || body.decisions || body.action_items),
          action_items_confirmed: kept.size,
        },
      })
      return await transaction.recapDraft.findFirst({ where: { recap_draft_id: draft.recap_draft_id } })
    })
    await anis_recap_notify_members(vault, room, {
      type: 'anis.recap',
      room_uid: room.room_uid,
      status: confirming ? 'confirmed' : 'discarded',
      recap_draft_version: saved!.recap_draft_version,
    })
    const view = service_anis_recap.view(room, saved, member.room_member_role)
    return { data: { ...view, people: await recap_people(database, view.recap) } }
  },
}
