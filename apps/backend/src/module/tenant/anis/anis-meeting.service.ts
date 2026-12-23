import type { RedisClient } from 'bun'
import type { create_database_client } from '@db/client.db'
import { lib_room_presence } from '@lib/room-stream.lib'
import type { Room } from '@db/generated/tenant/client.ts'
import type { room_vault } from '@module/main/participants/room.service'
import { service_anis } from '@module/tenant/anis/anis.service'
import { clerk_agent_question, clerk_content_words } from '@agents/anis/clerk/clerk.ai'

// What the meeting_* tools read (guideline §7.1). Every function takes the room from the call
// context, never from the model, and reads that room's vault only.
export type anis_meeting_scope = {
  vault: room_vault
  room: Room
  database: ReturnType<typeof create_database_client>
  // Who is in the room now (LiveKit webhook). Without it, in_room is null: not known.
  redis?: RedisClient
}

export const anis_search_limit_max = 20

// One read of the transcript per question: Voice runs its searches (words of the question, the
// latest phrases) at the same time on the same scope, so they share the rows. Short-lived, so
// a scope used again later reads the phrases saved since.
const anis_rows_ttl_ms = 2_000
const anis_rows = new WeakMap<anis_meeting_scope, { at: number; rows: ReturnType<typeof anis_read_rows> }>()

async function anis_read_rows(scope: anis_meeting_scope) {
  const asked = await service_anis.asked_phrases(scope.vault, scope.room.room_id)
  const rows = await scope.vault.transcript.findMany({
    where: { room_id: scope.room.room_id, deleted_at: null },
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
  return rows.filter((row) => !asked.has(`${row.user_id}:${row.transcript_segment_id}`))
}

function anis_transcript_rows(scope: anis_meeting_scope) {
  const cached = anis_rows.get(scope)
  if (cached && Date.now() - cached.at < anis_rows_ttl_ms) return cached.rows
  const rows = anis_read_rows(scope)
  anis_rows.set(scope, { at: Date.now(), rows })
  // A failed read is not kept: the next search tries again.
  rows.catch(() => anis_rows.delete(scope))
  return rows
}
const anis_span_text_max = 400

function anis_ids(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String) : []
}

// The asker's own private points are cited as mine:<key>. Host keys are [A-Za-z0-9_-] only,
// so the two can never be confused.
export const anis_private_goal_prefix = 'mine:'

// The asker: whose private agenda joins the meeting's (Voice answering a person's question).
// Null or missing: the meeting's brief only (the Scribe, the workflow, any shared read).
type anis_asker = number | null | undefined

const same_word = (a: string, b: string) => a === b || (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a)))

export const service_anis_meeting = {
  async brief(scope: anis_meeting_scope) {
    return await service_anis.load(scope.vault, scope.room.room_id)
  },

  // The asker's private agenda (never anyone else's). Null without an asker or an agenda.
  async private_brief(scope: anis_meeting_scope, asker: anis_asker) {
    if (asker === null || asker === undefined) return null
    return await service_anis.private_load(scope.vault, scope.room.room_id, asker)
  },

  // Points with the Clerk's state: one source of truth for alerts, answers and the recap. With
  // an asker, their own private points follow the meeting's, marked private.
  async agenda(scope: anis_meeting_scope, asker?: anis_asker) {
    const [found, own] = await Promise.all([service_anis_meeting.brief(scope), service_anis_meeting.private_brief(scope, asker)])
    return {
      items: [
        ...(found?.items ?? []).map((item) => ({
          item_id: item.room_agenda_item_key,
          title: item.room_agenda_item_title,
          hints: item.room_agenda_item_hints,
          critical: item.room_agenda_item_critical,
          state: item.room_agenda_item_state,
          covered_span_ids: anis_ids(item.room_agenda_item_covered_span_ids),
        })),
        ...(own?.items ?? []).map((item) => ({
          item_id: `${anis_private_goal_prefix}${item.room_private_item_key}`,
          title: item.room_private_item_title,
          hints: item.room_private_item_hints,
          critical: item.room_private_item_critical,
          state: item.room_private_item_state,
          covered_span_ids: anis_ids(item.room_private_item_covered_span_ids),
          private: true as const,
        })),
      ],
    }
  },

  // Goals are the points marked critical (the musts); with none marked, every point. The
  // meeting's and the asker's private agenda each by this rule.
  async goals(scope: anis_meeting_scope, asker?: anis_asker) {
    const { items } = await service_anis_meeting.agenda(scope, asker)
    const pick = (list: typeof items) => {
      const critical = list.filter((item) => item.critical)
      return critical.length ? critical : list
    }
    const shared = items.filter((item) => !('private' in item))
    const own = items.filter((item) => 'private' in item)
    return {
      goals: [...pick(shared), ...pick(own)].map((item) => ({
        goal_id: item.item_id,
        title: item.title,
        critical: item.critical,
        state: item.state,
        ...('private' in item ? { private: true as const } : {}),
      })),
    }
  },

  async briefing(scope: anis_meeting_scope, asker?: anis_asker) {
    const [found, own] = await Promise.all([service_anis_meeting.brief(scope), service_anis_meeting.private_brief(scope, asker)])
    const shared = found
      ? { goal: found.brief.room_brief_goal, planned_minutes: found.brief.room_brief_minutes, has_brief: true }
      : { goal: '', planned_minutes: null, has_brief: false }
    return own ? { ...shared, private_goal: own.brief.room_private_brief_goal, private_planned_minutes: own.brief.room_private_brief_minutes } : shared
  },

  // Meeting time from the backend clock (the room timer); the browser clock is not trusted.
  async clock(scope: anis_meeting_scope, now = new Date()) {
    const found = await service_anis_meeting.brief(scope)
    const started = scope.room.room_started_at
    const end = scope.room.room_status === 'closed' && scope.room.room_closed_at ? scope.room.room_closed_at : now
    const elapsed_s = started ? Math.max(0, Math.floor((end.getTime() - started.getTime()) / 1000)) : null
    const planned_minutes = found?.brief.room_brief_minutes ?? null
    return {
      started_at: started?.toISOString() ?? null,
      elapsed_minutes: elapsed_s === null ? null : Math.floor(elapsed_s / 60),
      planned_minutes,
      minutes_left: elapsed_s === null || planned_minutes === null ? null : Math.max(0, Math.round(planned_minutes - elapsed_s / 60)),
      closed: scope.room.room_status === 'closed',
    }
  },

  // The room's people: user ids and names from the roster, never guessed from voices. in_room:
  // in the meeting now (participant_joined / participant_left, guideline §8.2); false for people
  // invited who never came or who have left; null when presence is not known.
  async roster(scope: anis_meeting_scope) {
    const present = scope.redis ? await lib_room_presence(scope.redis, scope.room.room_uid) : null
    const members = await scope.vault.roomMember.findMany({
      where: { room_id: scope.room.room_id, deleted_at: null, room_member_banned_at: null },
      select: { user_id: true, room_member_role: true, room_member_status: true },
    })
    const users = members.length
      ? await scope.database.main_db.user.findMany({
          where: { user_id: { in: members.map((member) => member.user_id) } },
          select: { user_id: true, user_first_name: true, user_last_name: true },
        })
      : []
    const names = new Map(users.map((user) => [user.user_id, `${user.user_first_name} ${user.user_last_name}`.trim()]))
    return {
      people: members.map((member) => ({
        user_id: member.user_id,
        speaker_label: `user_${member.user_id}`,
        display_name: names.get(member.user_id) || `User ${member.user_id}`,
        role: member.room_member_role,
        status: member.room_member_status,
        in_room: present ? present.has(member.user_id) : null,
      })),
    }
  },

  // Keyword search over the spoken text and its saved translations (MVP1: no vectors). Returns
  // span_ids so every claim can be cited; small windows fit the model's 16k context.
  async search_transcript(
    scope: anis_meeting_scope,
    input: { query: string; from_ms?: number; to_ms?: number; limit?: number },
  ) {
    const query_words = [...new Set(clerk_content_words(input.query))]
    const limit = Math.min(Math.max(1, input.limit ?? 10), anis_search_limit_max)
    const started = scope.room.room_started_at
    const rows = await anis_transcript_rows(scope)
    const scored = rows
      .map((row) => {
        const at_ms = started ? Math.max(0, row.created_at.getTime() - started.getTime()) : row.transcript_started_ms
        const texts = [row.transcript_text, ...row.translations.map((translation) => translation.translation_text)]
        const words = texts.flatMap(clerk_content_words)
        const score = query_words.filter((query) => words.some((word) => same_word(query, word))).length
        return { row, at_ms, score }
      })
      .filter(({ row, at_ms }) => !clerk_agent_question(row.transcript_text) && (input.from_ms === undefined || at_ms >= input.from_ms) && (input.to_ms === undefined || at_ms <= input.to_ms))
      .filter(({ score }) => query_words.length === 0 || score > 0)
    // Best matches first; with no words to match (a time window only), the latest phrases.
    const chosen = query_words.length ? scored.sort((a, b) => b.score - a.score || a.at_ms - b.at_ms).slice(0, limit) : scored.slice(-limit)
    return {
      spans: chosen
        .sort((a, b) => a.at_ms - b.at_ms)
        .map(({ row, at_ms }) => ({
          span_id: row.transcript_segment_id,
          user_id: row.user_id,
          speaker_label: `user_${row.user_id}`,
          language: row.transcript_language,
          text: row.transcript_text.slice(0, anis_span_text_max),
          translations: Object.fromEntries(row.translations.map((translation) => [translation.translation_language, translation.translation_text.slice(0, anis_span_text_max)])),
          at_seconds: Math.floor(at_ms / 1000),
        })),
    }
  },

  // For the Citation Check: the ids that exist in this meeting, and the asker's own private
  // points (another person's private points are never citable).
  async citable(scope: anis_meeting_scope, asker?: anis_asker) {
    const [rows, found, own] = await Promise.all([
      scope.vault.transcript.findMany({ where: { room_id: scope.room.room_id, deleted_at: null }, select: { transcript_segment_id: true } }),
      service_anis_meeting.brief(scope),
      service_anis_meeting.private_brief(scope, asker),
    ])
    return {
      span_ids: new Set(rows.map((row) => row.transcript_segment_id)),
      goals: new Map([
        ...(found?.items ?? []).map((item) => [item.room_agenda_item_key, item.room_agenda_item_title] as const),
        ...(own?.items ?? []).map((item) => [`${anis_private_goal_prefix}${item.room_private_item_key}`, item.room_private_item_title] as const),
      ]),
    }
  },
}
