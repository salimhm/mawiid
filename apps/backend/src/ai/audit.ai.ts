import { createHash } from 'node:crypto'
import type { Audit } from '@db/generated/tenant/client.ts'
import { lib_tenant_id } from '@lib/tenant.lib'

// The Audit Chain for agent rows (architecture §3, §6; guideline §8.2). Append only: each row
// hashes its own content with the hash of the room's previous chained row. A unique index on
// (room_id, audit_prev_hash) means two writers cannot both extend the same row, so the chain
// cannot fork (guideline §11.2, challenge 14); the loser reads the new end and tries again.
// Every row carries tenant_id and agent (architecture §8). Ids and counts only, never content.

export type ai_agent_name = 'anis' | 'adel' | 'azimuth' | 'router' | 'gate' | 'ingest' | 'retention'

export type ai_audit_entry = {
  room_id: number
  room_uid: string
  user_id: number | null
  agent: ai_agent_name
  action: string
  metadata?: Record<string, unknown>
}

type audit_db = { audit: { findFirst: (args: any) => Promise<Pick<Audit, 'audit_hash'> | null>; create: (args: any) => Promise<Audit> } }

// A busy room (three Voice calls, the Clerk, the backend) can race for the same link: each
// round one writer wins and the rest re-read the end after a short random pause.
const ai_audit_attempts = 25
const ai_audit_backoff_ms = 20

export function ai_audit_genesis(room_id: number) {
  return `genesis:room:${room_id}`
}

// Stable JSON: keys sorted at every level, so the same content always hashes the same.
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value && typeof value === 'object')
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`)
      .join(',')}}`
  return JSON.stringify(value ?? null)
}

export function ai_audit_hash(row: Pick<Audit, 'room_id' | 'user_id' | 'audit_action' | 'audit_target' | 'audit_metadata' | 'created_at'>, prev_hash: string) {
  return createHash('sha256')
    .update(canonical([prev_hash, row.room_id, row.user_id, row.audit_action, row.audit_target, row.audit_metadata, row.created_at.toISOString()]))
    .digest('hex')
}

export async function ai_audit_append(db: audit_db, entry: ai_audit_entry) {
  const audit_metadata = { room_uid: entry.room_uid, tenant_id: lib_tenant_id(), agent: entry.agent, ...entry.metadata }
  for (let attempt = 1; ; attempt++) {
    const last = await db.audit.findFirst({
      where: { room_id: entry.room_id, audit_hash: { not: null } },
      orderBy: { audit_id: 'desc' },
      select: { audit_hash: true },
    })
    const audit_prev_hash = last?.audit_hash ?? ai_audit_genesis(entry.room_id)
    const row = {
      room_id: entry.room_id,
      user_id: entry.user_id,
      audit_action: entry.action,
      audit_target: `room_${entry.room_uid}`,
      audit_metadata,
      created_at: new Date(),
    }
    try {
      return await db.audit.create({ data: { ...row, audit_prev_hash, audit_hash: ai_audit_hash(row, audit_prev_hash) } })
    } catch (error) {
      const taken = typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002'
      if (!taken || attempt >= ai_audit_attempts) throw error
      await Bun.sleep(Math.random() * ai_audit_backoff_ms)
    }
  }
}

// Walks a room's chain from the start: every link must point at the row before it, and every
// hash must match the row's content. Returns the first broken row, if any.
export async function ai_audit_verify(db: { audit: { findMany: (args: any) => Promise<Audit[]> } }, room_id: number) {
  const rows = await db.audit.findMany({ where: { room_id, audit_hash: { not: null } }, orderBy: { audit_id: 'asc' } })
  let prev = ai_audit_genesis(room_id)
  for (const row of rows) {
    if (row.audit_prev_hash !== prev || row.audit_hash !== ai_audit_hash(row, prev)) return { ok: false as const, rows: rows.length, broken_at: row.audit_id }
    prev = row.audit_hash
  }
  return { ok: true as const, rows: rows.length }
}
