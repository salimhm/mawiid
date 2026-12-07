import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import type { Room } from '@db/generated/tenant/client.ts'
import { create_test_vault } from '@db/test-vault.db'
import { ai_audit_append, ai_audit_genesis, ai_audit_verify } from '@ai/audit.ai'

let fixture: Awaited<ReturnType<typeof create_test_vault>>
let room: Room
const room_uid = '00000000-0000-4000-8000-000000000011'
const entry = (action: string, metadata: Record<string, unknown> = {}) => ({ room_id: room.room_id, room_uid, user_id: 2, agent: 'anis' as const, action, metadata })

beforeEach(async () => {
  fixture = await create_test_vault()
  room = await fixture.vault.room.create({
    data: { room_uid, room_title: 'x', room_type: 'group', room_status: 'live', room_visibility: 'private', room_max_participants: 2, user_id: 1 },
  })
})

afterEach(async () => {
  await fixture.close()
})

describe('ai_audit_append', () => {
  test('chains rows from the genesis, with tenant_id and agent on each', async () => {
    const first = await ai_audit_append(fixture.vault, entry('anis.answer', { outcome: 'answered' }))
    const second = await ai_audit_append(fixture.vault, entry('anis.alert'))

    expect(first.audit_prev_hash).toBe(ai_audit_genesis(room.room_id))
    expect(second.audit_prev_hash).toBe(first.audit_hash)
    expect(first.audit_metadata).toEqual({ room_uid, tenant_id: 'test-tenant', agent: 'anis', outcome: 'answered' })
    expect(await ai_audit_verify(fixture.vault, room.room_id)).toEqual({ ok: true, rows: 2 })
  })

  test('rows written at the same time never fork the chain', async () => {
    await Promise.all(Array.from({ length: 12 }, (_, index) => ai_audit_append(fixture.vault, entry('ai.tool.call', { index }))))
    const rows = await fixture.vault.audit.findMany({ orderBy: { audit_id: 'asc' } })
    expect(new Set(rows.map((row) => row.audit_prev_hash)).size).toBe(12)
    expect(await ai_audit_verify(fixture.vault, room.room_id)).toEqual({ ok: true, rows: 12 })
  })

  test('the database refuses a second row on the same link', async () => {
    const first = await ai_audit_append(fixture.vault, entry('anis.answer'))
    await expect(
      (async () => await fixture.vault.audit.create({
        data: { room_id: room.room_id, user_id: null, audit_action: 'x', audit_target: 'x', audit_metadata: {}, audit_prev_hash: first.audit_prev_hash, audit_hash: 'f'.repeat(64) },
      }))(),
    ).rejects.toMatchObject({ code: 'P2002' })
  })
})

describe('ai_audit_verify', () => {
  test('finds an edited row and a removed row', async () => {
    const rows = []
    for (const action of ['a', 'b', 'c']) rows.push(await ai_audit_append(fixture.vault, entry(action)))
    await fixture.vault.audit.update({ where: { audit_id: rows[1]!.audit_id }, data: { audit_metadata: { room_uid, tampered: true } } })
    expect(await ai_audit_verify(fixture.vault, room.room_id)).toEqual({ ok: false, rows: 3, broken_at: rows[1]!.audit_id })

    await fixture.vault.audit.delete({ where: { audit_id: rows[1]!.audit_id } })
    expect(await ai_audit_verify(fixture.vault, room.room_id)).toEqual({ ok: false, rows: 2, broken_at: rows[2]!.audit_id })
  })

  test('rows of other parts of the app (not chained) are left out', async () => {
    await fixture.vault.audit.create({ data: { room_id: room.room_id, user_id: 1, audit_action: 'room.update', audit_target: 'x', audit_metadata: {} } })
    await ai_audit_append(fixture.vault, entry('anis.answer'))
    expect(await ai_audit_verify(fixture.vault, room.room_id)).toEqual({ ok: true, rows: 1 })
  })
})
