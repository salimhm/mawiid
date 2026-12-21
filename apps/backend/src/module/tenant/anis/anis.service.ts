import type { RedisClient } from 'bun'
import type { Static } from 'elysia'
import type { create_database_client } from '@db/client.db'
import type { AnisAlert, AnisPrivateAlert, AnisQuestion, RoomAgendaItem, RoomBrief, RoomPrivateBrief, RoomPrivateItem } from '@db/generated/tenant/client.ts'
import type { lib_dto_payload } from '@lib/dto.lib'
import { lib_error } from '@lib/error.lib'
import { lib_tenant_id } from '@lib/tenant.lib'
import { ai_audit_append } from '@ai/audit.ai'
import { lib_agents_alive_key, lib_room_stream_activate, lib_room_stream_append } from '@lib/room-stream.lib'
import { room_stream_event, type type_anis_answer } from '@contracts/room'
import { service_room, type room_vault } from '@module/main/participants/room.service'
import { service_vault_migration } from '@module/main/vault/vault-migration.service'
import { dto_anis } from '@module/tenant/anis/anis.dto'
import { clerk_heard_cue } from '@agents/anis/clerk/clerk.ai'

type anis_brief_view = Static<typeof dto_anis.brief_find.response[200]>['data']

function anis_span_ids(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String) : []
}

// One question at a time per person: the model is shared by every meeting (guideline §5.5).
const anis_ask_interval_ms = 3000

export const service_anis = {
  question_view(question: AnisQuestion) {
    return {
      anis_question_uid: question.anis_question_uid,
      status: question.anis_question_status,
      answer: (question.anis_question_answer as type_anis_answer | null) ?? null,
      created_at: question.created_at,
      answered_at: question.answered_at,
    }
  },

  async ask(
    body: Static<typeof dto_anis.ask.body>,
    payload: lib_dto_payload,
    database: ReturnType<typeof create_database_client>,
    redis: RedisClient,
  ): Promise<Static<(typeof dto_anis.ask.response)[200]>> {
    const { vault, room } = await service_room.authorize(body.room_uid, payload, database, redis)
    if (room.room_status === 'closed') throw lib_error.room_closed
    if (!(await redis.exists(lib_agents_alive_key))) throw lib_error.agents_unavailable
    const fresh = await redis.send('SET', [`anis:ask:${room.room_uid}:${payload.user_id}`, '1', 'PX', String(anis_ask_interval_ms), 'NX'])
    if (!fresh) throw lib_error.too_many_requests

    const question = await service_vault_migration.run(room.room_uid, database, () =>
      vault.anisQuestion.create({
        data: {
          tenant_id: lib_tenant_id(),
          anis_question_uid: crypto.randomUUID(),
          room_id: room.room_id,
          user_id: payload.user_id,
          anis_question_text: body.question.trim(),
          anis_question_span_ids: [...new Set(body.transcript_segment_ids ?? [])],
        },
      }),
    )
    // Ids only on the stream: the question text stays in the vault.
    await lib_room_stream_append(redis, room.room_uid, [
      {
        type: room_stream_event.anis_question,
        data: { room_uid: room.room_uid, anis_question_uid: question.anis_question_uid, user_id: payload.user_id },
      },
    ])
    return { data: service_anis.question_view(question) }
  },

  async ask_find(
    query: Static<typeof dto_anis.ask_find.query>,
    payload: lib_dto_payload,
    database: ReturnType<typeof create_database_client>,
    redis: RedisClient,
  ): Promise<Static<(typeof dto_anis.ask_find.response)[200]>> {
    const { vault, room } = await service_room.authorize(query.room_uid, payload, database, redis)
    const question = await service_vault_migration.run(room.room_uid, database, () =>
      vault.anisQuestion.findFirst({ where: { anis_question_uid: query.anis_question_uid, room_id: room.room_id } }),
    )
    // Answers go to the asker only.
    if (!question || question.user_id !== payload.user_id) throw lib_error.not_found
    return { data: service_anis.question_view(question) }
  },

  // The phrases that were questions to Anis, as `user:segment`. The user is part of it: nobody can
  // take someone else's phrase out of the meeting by naming it in a question.
  async asked_phrases(vault: room_vault, room_id: number) {
    const rows = await vault.anisQuestion.findMany({ where: { room_id }, select: { user_id: true, anis_question_span_ids: true } })
    return new Set(rows.flatMap((row) => anis_span_ids(row.anis_question_span_ids).map((id) => `${row.user_id}:${id}`)))
  },

  view(room_uid: string, brief: RoomBrief, items: RoomAgendaItem[], alerts: AnisAlert[] = []): NonNullable<anis_brief_view> {
    return {
      room_uid,
      room_brief_goal: brief.room_brief_goal,
      room_brief_minutes: brief.room_brief_minutes,
      room_brief_version: brief.room_brief_version,
      updated_at: brief.updated_at,
      items: items.map((item) => ({
        room_agenda_item_key: item.room_agenda_item_key,
        room_agenda_item_title: item.room_agenda_item_title,
        room_agenda_item_hints: item.room_agenda_item_hints,
        room_agenda_item_critical: item.room_agenda_item_critical,
        room_agenda_item_position: item.room_agenda_item_position,
        room_agenda_item_state: item.room_agenda_item_state,
        room_agenda_item_hits: item.room_agenda_item_hits,
        room_agenda_item_covered_span_ids: anis_span_ids(item.room_agenda_item_covered_span_ids),
        room_agenda_item_covered_at: item.room_agenda_item_covered_at,
      })),
      alerts: alerts.map((alert) => ({
        anis_alert_id: alert.anis_alert_id,
        kind: alert.anis_alert_kind,
        severity: alert.anis_alert_severity,
        title: alert.anis_alert_title,
        text: alert.anis_alert_text,
        item_keys: anis_span_ids(alert.anis_alert_item_keys),
        minutes_left: alert.anis_alert_minutes_left,
        created_at: alert.created_at,
      })),
    }
  },

  // The Clerk's goal cards on the meeting's brief, for every member (book §6).
  async alerts(vault: room_vault, room_id: number) {
    return await vault.anisAlert.findMany({ where: { room_id }, orderBy: { created_at: 'asc' } })
  },

  // The phrase that covered each covered point and the cue heard in it (book §7.1: "the host can
  // see the cue and the span"). For the person the points belong to, or the meeting's members.
  async evidence(vault: room_vault, room_id: number, items: { key: string; hints: string; state: string; span_ids: unknown }[]) {
    const covered = items.flatMap((item) => {
      const span_id = item.state === 'covered' ? anis_span_ids(item.span_ids)[0] : undefined
      return span_id ? [{ ...item, span_id }] : []
    })
    if (!covered.length) return []
    const spans = await vault.transcript.findMany({
      where: { room_id, deleted_at: null, transcript_segment_id: { in: covered.map((item) => item.span_id) } },
      select: { transcript_segment_id: true, transcript_text: true, translations: { where: { deleted_at: null }, select: { translation_text: true } } },
    })
    return covered.flatMap((item): { item_key: string; span_id: string; cue: string | null; text: string }[] => {
      const span = spans.find((entry) => entry.transcript_segment_id === item.span_id)
      if (!span) return []
      // The cue can be in a translation: that text is the one to show.
      for (const text of [span.transcript_text, ...span.translations.map((entry) => entry.translation_text)]) {
        const cue = clerk_heard_cue(item.hints, text)
        if (cue) return [{ item_key: item.key, span_id: item.span_id, cue, text }]
      }
      return [{ item_key: item.key, span_id: item.span_id, cue: null, text: span.transcript_text }]
    })
  },

  // The brief of a room and its live points, in order. Null when there is none.
  async load(vault: room_vault, room_id: number) {
    const brief = await vault.roomBrief.findFirst({ where: { room_id, deleted_at: null } })
    if (!brief) return null
    const items = await vault.roomAgendaItem.findMany({
      where: { room_id, deleted_at: null },
      orderBy: { room_agenda_item_position: 'asc' },
    })
    return { brief, items }
  },

  async brief_find(
    query: Static<typeof dto_anis.brief_find.query>,
    payload: lib_dto_payload,
    database: ReturnType<typeof create_database_client>,
    redis: RedisClient,
  ): Promise<Static<(typeof dto_anis.brief_find.response)[200]>> {
    const { vault, room } = await service_room.authorize(query.room_uid, payload, database, redis)
    const found = await service_vault_migration.run(room.room_uid, database, () => service_anis.load(vault, room.room_id))
    if (!found) return { data: null }
    const alerts = await service_anis.alerts(vault, room.room_id)
    const evidence = await service_anis.evidence(
      vault,
      room.room_id,
      found.items.map((item) => ({ key: item.room_agenda_item_key, hints: item.room_agenda_item_hints, state: item.room_agenda_item_state, span_ids: item.room_agenda_item_covered_span_ids })),
    )
    return { data: { ...service_anis.view(room.room_uid, found.brief, found.items, alerts), evidence } }
  },

  async brief_update(
    body: Static<typeof dto_anis.brief_update.body>,
    payload: lib_dto_payload,
    database: ReturnType<typeof create_database_client>,
    redis: RedisClient,
  ): Promise<Static<(typeof dto_anis.brief_update.response)[200]>> {
    const { vault, room, member } = await service_room.authorize(body.room_uid, payload, database, redis)
    if (member.room_member_role !== 'host') throw lib_error.forbidden
    if (room.room_status === 'closed') throw lib_error.room_closed
    const keys = body.items.map((item) => item.room_agenda_item_key)
    if (new Set(keys).size !== keys.length) throw lib_error.bad_request

    const save = () =>
      vault.$transaction(async (transaction) => {
        const now = new Date()
        const brief_data = {
          tenant_id: lib_tenant_id(),
          user_id: payload.user_id,
          room_brief_goal: (body.room_brief_goal ?? '').trim(),
          room_brief_minutes: body.room_brief_minutes,
        }
        const brief = await transaction.roomBrief.upsert({
          where: { room_id: room.room_id },
          create: { room_id: room.room_id, ...brief_data },
          update: { ...brief_data, room_brief_version: { increment: 1 }, updated_at: now, deleted_at: null },
        })
        for (const [position, item] of body.items.entries()) {
          const fields = {
            room_agenda_item_title: item.room_agenda_item_title.trim(),
            room_agenda_item_hints: (item.room_agenda_item_hints ?? '').trim(),
            room_agenda_item_critical: item.room_agenda_item_critical ?? false,
            room_agenda_item_position: position,
          }
          // Coverage stays: the Clerk recomputes it from the transcript on its next run.
          await transaction.roomAgendaItem.upsert({
            where: {
              room_id_room_agenda_item_key: { room_id: room.room_id, room_agenda_item_key: item.room_agenda_item_key },
            },
            create: {
              room_id: room.room_id,
              room_agenda_item_key: item.room_agenda_item_key,
              room_agenda_item_covered_span_ids: [],
              ...fields,
            },
            update: { ...fields, updated_at: now, deleted_at: null },
          })
        }
        await transaction.roomAgendaItem.updateMany({
          where: { room_id: room.room_id, deleted_at: null, room_agenda_item_key: { notIn: keys } },
          data: { deleted_at: now },
        })
        // Counts only: the brief is the host's text, not something to copy into the audit.
        await ai_audit_append(transaction, {
          room_id: room.room_id,
          room_uid: room.room_uid,
          user_id: payload.user_id,
          agent: 'anis',
          action: 'anis.brief.update',
          metadata: { room_brief_version: brief.room_brief_version, items: body.items.length },
        })
        return brief
      })

    await service_vault_migration.run(room.room_uid, database, save)
    // The Clerk follows rooms with a brief, even before the first phrase is saved.
    await lib_room_stream_activate(redis, room.room_uid)
    const found = await service_anis.load(vault, room.room_id)
    const alerts = await service_anis.alerts(vault, room.room_id)
    return { data: service_anis.view(room.room_uid, found!.brief, found!.items, alerts) }
  },

  // ---------------------------------------------------------------- private agendas
  // A member other than the host may keep their own agenda for the meeting. It is theirs only:
  // every read and write below is keyed on the caller's own user_id, nothing returns another
  // person's, and the shared reads (brief_find, the recap) never touch these tables.

  private_view(
    room_uid: string,
    brief: RoomPrivateBrief,
    items: RoomPrivateItem[],
    alerts: AnisPrivateAlert[] = [],
  ): NonNullable<anis_brief_view> {
    return {
      room_uid,
      room_brief_goal: brief.room_private_brief_goal,
      room_brief_minutes: brief.room_private_brief_minutes,
      room_brief_version: brief.room_private_brief_version,
      updated_at: brief.updated_at,
      items: items.map((item) => ({
        room_agenda_item_key: item.room_private_item_key,
        room_agenda_item_title: item.room_private_item_title,
        room_agenda_item_hints: item.room_private_item_hints,
        room_agenda_item_critical: item.room_private_item_critical,
        room_agenda_item_position: item.room_private_item_position,
        room_agenda_item_state: item.room_private_item_state,
        room_agenda_item_hits: item.room_private_item_hits,
        room_agenda_item_covered_span_ids: anis_span_ids(item.room_private_item_covered_span_ids),
        room_agenda_item_covered_at: item.room_private_item_covered_at,
      })),
      alerts: alerts.map((alert) => ({
        anis_alert_id: alert.anis_private_alert_id,
        kind: alert.anis_private_alert_kind,
        severity: alert.anis_private_alert_severity,
        title: alert.anis_private_alert_title,
        text: alert.anis_private_alert_text,
        item_keys: anis_span_ids(alert.anis_private_alert_item_keys),
        minutes_left: alert.anis_private_alert_minutes_left,
        created_at: alert.created_at,
      })),
    }
  },

  // One person's private agenda in a room and its points, in order. Null when there is none.
  async private_load(vault: room_vault, room_id: number, user_id: number) {
    const brief = await vault.roomPrivateBrief.findFirst({ where: { room_id, user_id, deleted_at: null } })
    if (!brief) return null
    const items = await vault.roomPrivateItem.findMany({
      where: { room_id, user_id, deleted_at: null },
      orderBy: { room_private_item_position: 'asc' },
    })
    return { brief, items }
  },

  // Every private agenda of a room, for the Clerk only (it alerts each owner about their own).
  async private_load_all(vault: room_vault, room_id: number) {
    const briefs = await vault.roomPrivateBrief.findMany({ where: { room_id, deleted_at: null }, orderBy: { user_id: 'asc' } })
    if (!briefs.length) return []
    const items = await vault.roomPrivateItem.findMany({
      where: { room_id, deleted_at: null, user_id: { in: briefs.map((brief) => brief.user_id) } },
      orderBy: [{ user_id: 'asc' }, { room_private_item_position: 'asc' }],
    })
    return briefs.map((brief) => ({ brief, items: items.filter((item) => item.user_id === brief.user_id) }))
  },

  async private_alerts(vault: room_vault, room_id: number, user_id: number) {
    return await vault.anisPrivateAlert.findMany({ where: { room_id, user_id }, orderBy: { created_at: 'asc' } })
  },

  async private_brief_find(
    query: Static<typeof dto_anis.private_brief_find.query>,
    payload: lib_dto_payload,
    database: ReturnType<typeof create_database_client>,
    redis: RedisClient,
  ): Promise<Static<(typeof dto_anis.private_brief_find.response)[200]>> {
    const { vault, room } = await service_room.authorize(query.room_uid, payload, database, redis)
    return await service_vault_migration.run(room.room_uid, database, async () => {
      const found = await service_anis.private_load(vault, room.room_id, payload.user_id)
      if (!found) return { data: null }
      const alerts = await service_anis.private_alerts(vault, room.room_id, payload.user_id)
      const evidence = await service_anis.evidence(
        vault,
        room.room_id,
        found.items.map((item) => ({ key: item.room_private_item_key, hints: item.room_private_item_hints, state: item.room_private_item_state, span_ids: item.room_private_item_covered_span_ids })),
      )
      return { data: { ...service_anis.private_view(room.room_uid, found.brief, found.items, alerts), evidence } }
    })
  },

  async private_brief_update(
    body: Static<typeof dto_anis.private_brief_update.body>,
    payload: lib_dto_payload,
    database: ReturnType<typeof create_database_client>,
    redis: RedisClient,
  ): Promise<Static<(typeof dto_anis.private_brief_update.response)[200]>> {
    const { vault, room, member } = await service_room.authorize(body.room_uid, payload, database, redis)
    // The host's agenda is the meeting's brief (PUT /anis/brief), shared with the members.
    if (member.room_member_role === 'host') throw lib_error.forbidden
    if (room.room_status === 'closed') throw lib_error.room_closed
    const keys = body.items.map((item) => item.room_agenda_item_key)
    if (new Set(keys).size !== keys.length) throw lib_error.bad_request
    const user_id = payload.user_id

    const save = () =>
      vault.$transaction(async (transaction) => {
        const now = new Date()
        const brief_data = {
          tenant_id: lib_tenant_id(),
          room_private_brief_goal: (body.room_brief_goal ?? '').trim(),
          room_private_brief_minutes: body.room_brief_minutes,
        }
        const brief = await transaction.roomPrivateBrief.upsert({
          where: { room_id_user_id: { room_id: room.room_id, user_id } },
          create: { room_id: room.room_id, user_id, ...brief_data },
          update: { ...brief_data, room_private_brief_version: { increment: 1 }, updated_at: now, deleted_at: null },
        })
        for (const [position, item] of body.items.entries()) {
          const fields = {
            room_private_item_title: item.room_agenda_item_title.trim(),
            room_private_item_hints: (item.room_agenda_item_hints ?? '').trim(),
            room_private_item_critical: item.room_agenda_item_critical ?? false,
            room_private_item_position: position,
          }
          // Coverage stays: the Clerk recomputes it from the transcript on its next run.
          await transaction.roomPrivateItem.upsert({
            where: {
              room_id_user_id_room_private_item_key: { room_id: room.room_id, user_id, room_private_item_key: item.room_agenda_item_key },
            },
            create: { room_id: room.room_id, user_id, room_private_item_key: item.room_agenda_item_key, room_private_item_covered_span_ids: [], ...fields },
            update: { ...fields, updated_at: now, deleted_at: null },
          })
        }
        await transaction.roomPrivateItem.updateMany({
          where: { room_id: room.room_id, user_id, deleted_at: null, room_private_item_key: { notIn: keys } },
          data: { deleted_at: now },
        })
        // Counts only: the agenda is the person's own text.
        await ai_audit_append(transaction, {
          room_id: room.room_id,
          room_uid: room.room_uid,
          user_id,
          agent: 'anis',
          action: 'anis.private_brief.update',
          metadata: { room_private_brief_version: brief.room_private_brief_version, items: body.items.length },
        })
      })

    await service_vault_migration.run(room.room_uid, database, save)
    // The Clerk follows rooms with an agenda, even before the first phrase is saved.
    await lib_room_stream_activate(redis, room.room_uid)
    const found = await service_anis.private_load(vault, room.room_id, user_id)
    const alerts = await service_anis.private_alerts(vault, room.room_id, user_id)
    return { data: service_anis.private_view(room.room_uid, found!.brief, found!.items, alerts) }
  },
}
