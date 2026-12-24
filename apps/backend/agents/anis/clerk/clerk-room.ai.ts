import type { RedisClient } from 'bun'
import type { create_database_client } from '@db/client.db'
import type { Room } from '@db/generated/tenant/client.ts'
import { lib_error } from '@lib/error.lib'
import { lib_tenant_id } from '@lib/tenant.lib'
import { ai_audit_append } from '@ai/audit.ai'
import { service_room_route } from '@module/main/participants/room-route.service'
import type { room_vault } from '@module/main/participants/room.service'
import { service_vault_migration } from '@module/main/vault/vault-migration.service'
import { service_anis } from '@module/tenant/anis/anis.service'
import { lib_room_transcript_sealed_at } from '@lib/room-stream.lib'
import {
  clerk_brief_signature,
  clerk_due_alerts,
  clerk_result,
  clerk_tally,
  type clerk_progress,
  type clerk_alert,
  type clerk_brief,
  type clerk_segment,
  type clerk_state,
} from '@agents/anis/clerk/clerk.ai'

// One writer per room (guideline §11.2, challenge 14): a short Redis lock around each run.
const clerk_lock_ttl_ms = 30_000
const clerk_lock_release = "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end"
// Span ids kept per point: enough to cite, bounded for long meetings.
const clerk_span_ids_max = 50
// Phrase times kept per point for "now discussing" (last two minutes): far more than two
// minutes of speech.
const clerk_hit_ats_max = 200

// Per room, the counts so far and the last transcript row they include. Many rooms run at once
// for hours: each run adds only the phrases saved since the last one instead of re-reading the
// whole transcript every 15 s. In memory: after a restart, or on another agents instance, the
// first run reads the room once. Started over when the brief's words change, when a question was
// spoken (its phrases may be counted already), when a phrase
// already counted was removed, and for the last run of a closed room.
type clerk_cache_entry = { progress: clerk_progress; cursor: number; rows: number; last_at: number | null; asked: string }
const clerk_cache = new Map<string, clerk_cache_entry>()
const clerk_cache_max_rooms = 2_000

export function clerk_cache_clear() {
  clerk_cache.clear()
}

export type clerk_saved_alert = clerk_alert & { anis_alert_id: number; recipient_user_id: number; created_at: Date }
// A participant's private agenda after a run: for its owner only.
export type clerk_private_result = {
  user_id: number
  changed_items: number
  items: { key: string; state: clerk_state; hits: number }[]
  alerts: clerk_saved_alert[]
}
// transcript_sealed_at: when the room's transcript is (or was) sealed, from the vault; null
// while the room is open. The loop reads it so that a restart, which loses the room.closed
// event already read, still lets go of a sealed room.
export type clerk_run_result =
  | { ran: false; reason: 'locked' | 'no_room' }
  | { ran: false; reason: 'no_brief'; transcript_sealed_at: Date | null }
  | {
      ran: true
      transcript_sealed_at: Date | null
      host_user_id: number
      // The host's brief (empty when the room has only private agendas).
      changed_items: number
      items: { key: string; state: clerk_state; hits: number }[]
      alerts: clerk_saved_alert[]
      // Who sees the meeting's goal cards: everyone in the meeting (book §6). Set with new alerts.
      alert_user_ids?: number[]
      // Each participant's private agenda, for its owner only.
      private: clerk_private_result[]
    }

function clerk_sealed_at(room: Room, now: Date) {
  if (room.room_status !== 'closed') return null
  return room.room_closed_at ? lib_room_transcript_sealed_at(room.room_closed_at) : now
}

function clerk_same_ids(a: unknown, b: string[]) {
  return Array.isArray(a) && a.length === b.length && a.every((value, index) => String(value) === b[index])
}

// Meeting seconds of a phrase: from the room's start (the backend clock the timer shows),
// else from the caption worker's own clock.
function clerk_at(room: Room, created_at: Date, started_ms: number) {
  if (room.room_started_at) return Math.max(0, Math.floor((created_at.getTime() - room.room_started_at.getTime()) / 1000))
  return Math.floor(started_ms / 1000)
}

function clerk_p2002(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002'
}

async function clerk_host(vault: room_vault, room: Room) {
  const host = await vault.roomMember.findFirst({
    where: { room_id: room.room_id, room_member_role: 'host', deleted_at: null },
    select: { user_id: true },
  })
  return host?.user_id ?? room.user_id
}

async function clerk_members(vault: room_vault, room: Room, host_user_id: number) {
  const members = await vault.roomMember.findMany({
    where: { room_id: room.room_id, room_member_status: 'active', room_member_banned_at: null, deleted_at: null },
    select: { user_id: true },
  })
  return [...new Set([host_user_id, ...members.map((member) => member.user_id)])]
}

export const clerk_room = {
  // Updates coverage with the phrases saved since the last run (the whole transcript the first
  // time), writes the item states, and saves any time alert that is due. Safe to run any
  // number of times.
  async run(
    room_uid: string,
    database: ReturnType<typeof create_database_client>,
    redis: RedisClient,
    now = new Date(),
  ): Promise<clerk_run_result> {
    const lock = `anis:clerk:lock:${room_uid}`
    const owner = crypto.randomUUID()
    const acquired = await redis.send('SET', [lock, owner, 'NX', 'PX', String(clerk_lock_ttl_ms)])
    if (!acquired) return { ran: false, reason: 'locked' }
    try {
      return await service_vault_migration.run(room_uid, database, () => clerk_room.work(room_uid, database, redis, now))
    } finally {
      await redis.send('EVAL', [clerk_lock_release, '1', lock, owner]).catch(() => undefined)
    }
  },

  async work(
    room_uid: string,
    database: ReturnType<typeof create_database_client>,
    redis: RedisClient,
    now: Date,
  ): Promise<clerk_run_result> {
    let vault: room_vault
    try {
      vault = await service_room_route.find(room_uid, database, redis)
    } catch (error) {
      if (error === lib_error.room_not_found) return { ran: false, reason: 'no_room' }
      throw error
    }
    const room = await vault.room.findFirst({ where: { room_uid, deleted_at: null } })
    if (!room) return { ran: false, reason: 'no_room' }
    const [found, privates] = await Promise.all([service_anis.load(vault, room.room_id), service_anis.private_load_all(vault, room.room_id)])
    if (!found && !privates.length) return { ran: false, reason: 'no_brief', transcript_sealed_at: clerk_sealed_at(room, now) }

    const brief: clerk_brief = {
      goal: found?.brief.room_brief_goal ?? '',
      minutes: found?.brief.room_brief_minutes ?? 0,
      items: (found?.items ?? []).map((item) => ({
        key: item.room_agenda_item_key,
        title: item.room_agenda_item_title,
        hints: item.room_agenda_item_hints,
        critical: item.room_agenda_item_critical,
      })),
    }
    const private_briefs = privates.map(({ brief: own, items }) => ({
      user_id: own.user_id,
      rows: items,
      brief: {
        goal: own.room_private_brief_goal,
        minutes: own.room_private_brief_minutes,
        items: items.map((item) => ({
          key: item.room_private_item_key,
          title: item.room_private_item_title,
          hints: item.room_private_item_hints,
          critical: item.room_private_item_critical,
        })),
      } satisfies clerk_brief,
    }))
    // Every agenda of the room is counted in one pass over the phrases: the host's points, then
    // each private agenda's, with the owner in the key so the signature tells them apart.
    const all: clerk_brief = {
      goal: brief.goal,
      minutes: brief.minutes,
      items: [
        ...brief.items,
        ...private_briefs.flatMap((own) => own.brief.items.map((item) => ({ ...item, key: `p${own.user_id}:${item.key}` }))),
      ],
    }

    // What people said to Anis is not said to the meeting: "did we cover FX?" does not cover FX.
    const asked_phrases = await service_anis.asked_phrases(vault, room.room_id)
    const asked = [...asked_phrases].sort().join('\n')

    const closed = room.room_status === 'closed'
    let cached = closed ? undefined : clerk_cache.get(room_uid)
    if (cached && (cached.progress.signature !== clerk_brief_signature(all) || cached.asked !== asked)) cached = undefined
    if (cached) {
      const still = await vault.transcript.count({ where: { room_id: room.room_id, deleted_at: null, transcript_id: { lte: cached.cursor } } })
      if (still !== cached.rows) cached = undefined
    }

    // The spoken text and its saved translations: a French brief still finds a point that
    // was discussed in English or Darija when a translation was saved. Only new rows when the
    // counts so far are kept.
    const rows = await vault.transcript.findMany({
      where: { room_id: room.room_id, deleted_at: null, ...(cached ? { transcript_id: { gt: cached.cursor } } : {}) },
      orderBy: { transcript_id: 'asc' },
      select: {
        transcript_id: true,
        transcript_segment_id: true,
        user_id: true,
        transcript_text: true,
        transcript_started_ms: true,
        transcript_confidence: true,
        created_at: true,
        translations: { where: { deleted_at: null }, select: { translation_text: true } },
      },
    })
    const transcript: clerk_segment[] = rows.filter((row) => !asked_phrases.has(`${row.user_id}:${row.transcript_segment_id}`)).map((row) => ({
      id: row.transcript_segment_id,
      speaker_id: row.user_id,
      text: [row.transcript_text, ...row.translations.map((translation) => translation.translation_text)].join('\n'),
      at: clerk_at(room, row.created_at, row.transcript_started_ms),
      confidence: row.transcript_confidence,
    }))

    const progress = clerk_tally(all, transcript, cached?.progress, { span_ids: clerk_span_ids_max, hit_ats: clerk_hit_ats_max })
    const last_at = transcript.length ? transcript.at(-1)!.at : (cached?.last_at ?? null)
    if (closed) clerk_cache.delete(room_uid)
    else {
      clerk_cache.delete(room_uid) // re-inserted last: the oldest room is the first key
      if (clerk_cache.size >= clerk_cache_max_rooms) clerk_cache.delete(clerk_cache.keys().next().value!)
      clerk_cache.set(room_uid, { progress, cursor: rows.at(-1)?.transcript_id ?? cached?.cursor ?? 0, rows: (cached?.rows ?? 0) + rows.length, last_at, asked })
    }

    const running = room.room_started_at !== null && !closed
    const elapsed = running ? Math.max(0, Math.floor((now.getTime() - room.room_started_at!.getTime()) / 1000)) : null
    const at = elapsed ?? last_at ?? 0
    const analysis = clerk_result(brief, { signature: progress.signature, tallies: progress.tallies.slice(0, brief.items.length) }, at)

    let changed_items = 0
    for (const [index, item] of (found?.items ?? []).entries()) {
      const result = analysis.items[index]!
      const span_ids = result.span_ids.slice(-clerk_span_ids_max)
      const covered_at = result.state === 'covered' ? (item.room_agenda_item_covered_at ?? now) : null
      if (
        item.room_agenda_item_state === result.state &&
        item.room_agenda_item_hits === result.hits &&
        clerk_same_ids(item.room_agenda_item_covered_span_ids, span_ids) &&
        (item.room_agenda_item_covered_at?.getTime() ?? null) === (covered_at?.getTime() ?? null)
      )
        continue
      await vault.roomAgendaItem.update({
        where: { room_agenda_item_id: item.room_agenda_item_id },
        data: {
          room_agenda_item_state: result.state,
          room_agenda_item_hits: result.hits,
          room_agenda_item_covered_span_ids: span_ids,
          room_agenda_item_covered_at: covered_at,
          updated_at: now,
        },
      })
      changed_items++
    }

    // Both Clerk writes append audit (architecture §9.1): coverage when a point moved, and each
    // alert. Keys and counts only.
    const tenant_id = lib_tenant_id()
    if (changed_items > 0)
      await ai_audit_append(vault, {
        room_id: room.room_id,
        room_uid,
        user_id: null,
        agent: 'anis',
        action: 'anis.coverage',
        metadata: {
          changed_items,
          states: Object.fromEntries(analysis.items.map((item) => [item.key, item.state])),
        },
      })

    const fired_rows = await vault.anisAlert.findMany({ where: { room_id: room.room_id, anis_alert_kind: 'goal_open' }, select: { anis_alert_goal_id: true } })
    const fired = new Set(fired_rows.map((row) => row.anis_alert_goal_id))
    const due = clerk_due_alerts(brief, analysis, elapsed, fired)
    const host_user_id = await clerk_host(vault, room)
    const alerts: clerk_saved_alert[] = []
    if (due.length) {
      const recipient_user_id = host_user_id
      for (const alert of due) {
        try {
          const saved = await vault.anisAlert.create({
            data: {
              tenant_id,
              room_id: room.room_id,
              anis_alert_kind: alert.kind,
              anis_alert_goal_id: alert.item_keys[0]!,
              anis_alert_severity: alert.severity,
              anis_alert_title: alert.title,
              anis_alert_text: alert.text,
              anis_alert_item_keys: alert.item_keys,
              anis_alert_minutes_left: alert.minutes_left,
              recipient_user_id,
            },
          })
          await ai_audit_append(vault, {
            room_id: room.room_id,
            room_uid,
            user_id: recipient_user_id,
            agent: 'anis',
            action: 'anis.alert',
            metadata: { anis_alert_id: saved.anis_alert_id, kind: alert.kind, severity: alert.severity, item_keys: alert.item_keys, minutes_left: alert.minutes_left },
          })
          alerts.push({ ...alert, recipient_user_id, anis_alert_id: saved.anis_alert_id, created_at: saved.created_at })
        } catch (error) {
          // Already fired (unique room, kind and goal): another run saved it first.
          if (clerk_p2002(error)) continue
          throw error
        }
      }
    }

    // Private agendas: the same rules, each owner's own points, alerts to that owner only.
    const private_results: clerk_private_result[] = []
    let offset = brief.items.length
    for (const own of private_briefs) {
      const tallies = progress.tallies.slice(offset, offset + own.brief.items.length)
      offset += own.brief.items.length
      const own_analysis = clerk_result(own.brief, { signature: progress.signature, tallies }, at)
      let own_changed = 0
      for (const [index, item] of own.rows.entries()) {
        const result = own_analysis.items[index]!
        const span_ids = result.span_ids.slice(-clerk_span_ids_max)
        const covered_at = result.state === 'covered' ? (item.room_private_item_covered_at ?? now) : null
        if (
          item.room_private_item_state === result.state &&
          item.room_private_item_hits === result.hits &&
          clerk_same_ids(item.room_private_item_covered_span_ids, span_ids) &&
          (item.room_private_item_covered_at?.getTime() ?? null) === (covered_at?.getTime() ?? null)
        )
          continue
        await vault.roomPrivateItem.update({
          where: { room_private_item_id: item.room_private_item_id },
          data: {
            room_private_item_state: result.state,
            room_private_item_hits: result.hits,
            room_private_item_covered_span_ids: span_ids,
            room_private_item_covered_at: covered_at,
            updated_at: now,
          },
        })
        own_changed++
      }
      if (own_changed > 0)
        await ai_audit_append(vault, {
          room_id: room.room_id,
          room_uid,
          user_id: own.user_id,
          agent: 'anis',
          action: 'anis.private_coverage',
          metadata: { changed_items: own_changed, states: Object.fromEntries(own_analysis.items.map((item) => [item.key, item.state])) },
        })

      const own_fired_rows = await vault.anisPrivateAlert.findMany({
        where: { room_id: room.room_id, user_id: own.user_id, anis_private_alert_kind: 'goal_open' },
        select: { anis_private_alert_goal_id: true },
      })
      const own_fired = new Set(own_fired_rows.map((row) => row.anis_private_alert_goal_id))
      const own_alerts: clerk_saved_alert[] = []
      for (const alert of clerk_due_alerts(own.brief, own_analysis, elapsed, own_fired)) {
        try {
          const saved = await vault.anisPrivateAlert.create({
            data: {
              tenant_id,
              room_id: room.room_id,
              user_id: own.user_id,
              anis_private_alert_kind: alert.kind,
              anis_private_alert_goal_id: alert.item_keys[0]!,
              anis_private_alert_severity: alert.severity,
              anis_private_alert_title: alert.title,
              anis_private_alert_text: alert.text,
              anis_private_alert_item_keys: alert.item_keys,
              anis_private_alert_minutes_left: alert.minutes_left,
            },
          })
          await ai_audit_append(vault, {
            room_id: room.room_id,
            room_uid,
            user_id: own.user_id,
            agent: 'anis',
            action: 'anis.private_alert',
            metadata: { anis_private_alert_id: saved.anis_private_alert_id, kind: alert.kind, severity: alert.severity, item_keys: alert.item_keys, minutes_left: alert.minutes_left },
          })
          own_alerts.push({ ...alert, recipient_user_id: own.user_id, anis_alert_id: saved.anis_private_alert_id, created_at: saved.created_at })
        } catch (error) {
          if (clerk_p2002(error)) continue
          throw error
        }
      }
      private_results.push({
        user_id: own.user_id,
        changed_items: own_changed,
        items: own_analysis.items.map((item) => ({ key: item.key, state: item.state, hits: item.hits })),
        alerts: own_alerts,
      })
    }

    return {
      ran: true,
      transcript_sealed_at: clerk_sealed_at(room, now),
      host_user_id,
      changed_items,
      items: analysis.items.map((item) => ({ key: item.key, state: item.state, hits: item.hits })),
      alerts,
      ...(alerts.length ? { alert_user_ids: await clerk_members(vault, room, host_user_id) } : {}),
      private: private_results,
    }
  },
}
