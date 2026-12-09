import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import type { RedisClient } from 'bun'
import type { create_database_client } from '@db/client.db'
import type { Room, RoomMember } from '@db/generated/tenant/client.ts'
import { create_test_redis, create_test_vault } from '@db/test-vault.db'
import { lib_error } from '@lib/error.lib'
import type { type_anis_recap } from '@contracts/room'
import { service_room } from '@module/main/participants/room.service'
import { service_anis_recap } from '@module/tenant/anis/anis-recap.service'
import * as livekit from '@lib/livekit.lib'
import { room_topic } from '@contracts/room'

const authorize = spyOn(service_room, 'authorize')
const broadcast = spyOn(livekit, 'lib_livekit_broadcast').mockResolvedValue(undefined as never)
afterAll(() => {
  authorize.mockRestore()
  broadcast.mockRestore()
})

const room_uid = '00000000-0000-4000-8000-000000000010'
const database = {} as ReturnType<typeof create_database_client>
const host = { user_id: 1 }
const member = { user_id: 2 }
const recap: type_anis_recap = {
  meeting_id: room_uid,
  tenant_id: 'acme',
  summary: [{ text: 'Budget reviewed', span_ids: ['SG_1'] }],
  decisions: [{ text: 'Budget approved', span_ids: ['SG_1'], status: 'proposed' }],
  action_items: [
    { key: 'a1', text: 'Send the budget', proposed_owner: 2, due: 'Friday', status: 'proposed', span_ids: ['SG_1'] },
    { key: 'a2', text: 'Book the room', proposed_owner: null, due: null, status: 'proposed', span_ids: ['SG_1'] },
  ],
  uncovered_goals: [{ goal_id: 'p2', title: 'Roadmap dates' }],
  contributors: [{ speaker_label: 'user_1', roster_user_id: 1 }],
}

let fixture: Awaited<ReturnType<typeof create_test_vault>>
let room: Room
let redis: ReturnType<typeof create_test_redis>
const send = () => redis.redis as unknown as RedisClient

beforeEach(async () => {
  fixture = await create_test_vault()
  redis = create_test_redis()
  room = await fixture.vault.room.create({
    data: { room_uid, room_title: 'Plan', room_type: 'group', room_status: 'closed', room_visibility: 'private', room_max_participants: 10, user_id: 1, room_closed_at: new Date() },
  })
  const members: Record<number, RoomMember> = {}
  for (const [user_id, role] of [[1, 'host'], [2, 'member']] as const)
    members[user_id] = await fixture.vault.roomMember.create({ data: { room_id: room.room_id, user_id, room_member_role: role, room_member_status: 'active' } })
  await fixture.vault.transcript.create({
    data: { room_id: room.room_id, user_id: 1, transcript_segment_id: 'SG_1', transcript_language: 'en-US', transcript_text: 'x', transcript_started_ms: 0, transcript_ended_ms: 1 },
  })
  authorize.mockImplementation((async (_uid: string, payload: { user_id: number }) => ({ vault: fixture.vault, room, member: members[payload.user_id]! })) as never)
})

afterEach(async () => {
  await fixture.close()
})

async function draft() {
  const saved = await fixture.vault.recapDraft.create({ data: { room_id: room.room_id, recap_draft_body: recap } })
  for (const item of recap.action_items)
    await fixture.vault.actionProposal.create({
      data: {
        room_id: room.room_id,
        recap_draft_id: saved.recap_draft_id,
        action_proposal_key: item.key,
        action_proposal_text: item.text,
        action_proposal_owner_user_id: item.proposed_owner,
        action_proposal_due: item.due,
        action_proposal_span_ids: item.span_ids,
      },
    })
}

describe('service_anis_recap.find', () => {
  test('pending while Scribe drafts a closed room', async () => {
    expect((await service_anis_recap.find({ room_uid }, member, database, send())).data).toMatchObject({ status: 'pending', recap: null, can_confirm: false })
  })

  test('the draft is for the host only (red line 6)', async () => {
    await draft()
    const for_host = (await service_anis_recap.find({ room_uid }, host, database, send())).data
    expect(for_host).toMatchObject({ status: 'draft', recap_draft_version: 1, can_confirm: true, recap })
    const for_member = (await service_anis_recap.find({ room_uid }, member, database, send())).data
    expect(for_member).toMatchObject({ status: 'draft', can_confirm: false, recap: null })
  })
})

describe('service_anis_recap.confirm', () => {
  test('the host confirms with edits; members then see the confirmed recap', async () => {
    await draft()
    const result = await service_anis_recap.confirm(
      {
        room_uid,
        decision: 'confirm',
        recap_draft_version: 1,
        summary: [{ text: 'Budget reviewed and approved', span_ids: ['SG_1', 'SG_404'] }],
        action_items: [
          { key: 'a1', text: 'Send the budget to finance', proposed_owner: 2, due: 'Friday', keep: true },
          { key: 'a2', text: 'Book the room', proposed_owner: 77, due: null, keep: false },
        ],
      },
      host,
      database,
      send(),
    )
    expect(result.data).toMatchObject({ status: 'confirmed', recap_draft_version: 2, can_confirm: false })
    expect(result.data.recap?.summary).toEqual([{ text: 'Budget reviewed and approved', span_ids: ['SG_1'] }])
    expect(result.data.recap?.action_items.map((item) => [item.key, item.text, item.proposed_owner, item.status])).toEqual([
      ['a1', 'Send the budget to finance', 2, 'confirmed'],
      ['a2', 'Book the room', null, 'discarded'],
    ])
    expect(result.data.recap?.decisions).toEqual(recap.decisions)

    const proposals = await fixture.vault.actionProposal.findMany({ orderBy: { action_proposal_key: 'asc' } })
    expect(proposals.map((proposal) => [proposal.action_proposal_text, proposal.action_proposal_status])).toEqual([
      ['Send the budget to finance', 'confirmed'],
      ['Book the room', 'discarded'],
    ])
    const saved = await fixture.vault.recapDraft.findFirst()
    expect(saved).toMatchObject({ confirmed_by: 1, recap_draft_status: 'confirmed' })
    const audit = await fixture.vault.audit.findFirst({ where: { audit_action: 'anis.recap.confirm' } })
    expect(audit?.audit_metadata).toMatchObject({ edited: true, action_items_confirmed: 1 })

    expect((await service_anis_recap.find({ room_uid }, member, database, send())).data).toMatchObject({ status: 'confirmed', recap: result.data.recap })
  })

  test('discard: nothing is published, every proposal is discarded', async () => {
    await draft()
    const result = await service_anis_recap.confirm({ room_uid, decision: 'discard', recap_draft_version: 1 }, host, database, send())
    expect(result.data).toMatchObject({ status: 'discarded', recap: null })
    expect((await fixture.vault.actionProposal.findMany()).every((proposal) => proposal.action_proposal_status === 'discarded')).toBe(true)
    expect((await service_anis_recap.find({ room_uid }, member, database, send())).data.recap).toBeNull()
  })

  test('only the host, only the reviewed version, only once', async () => {
    await draft()
    await expect(service_anis_recap.confirm({ room_uid, decision: 'confirm', recap_draft_version: 1 }, member, database, send())).rejects.toBe(lib_error.forbidden)
    await expect(service_anis_recap.confirm({ room_uid, decision: 'confirm', recap_draft_version: 0 }, host, database, send())).rejects.toBe(lib_error.recap_changed)
    await service_anis_recap.confirm({ room_uid, decision: 'confirm', recap_draft_version: 1 }, host, database, send())
    await expect(service_anis_recap.confirm({ room_uid, decision: 'discard', recap_draft_version: 2 }, host, database, send())).rejects.toBe(lib_error.recap_changed)
  })

  test('no draft, nothing to confirm', async () => {
    await expect(service_anis_recap.confirm({ room_uid, decision: 'confirm', recap_draft_version: 1 }, host, database, send())).rejects.toBe(lib_error.not_found)
  })
})

describe('red line: a decision without span_ids is not a decision', () => {
  test('an edited decision citing no phrase of this meeting is refused, nothing is saved', async () => {
    await draft()
    const confirm = (body: Partial<Parameters<typeof service_anis_recap.confirm>[0]>) =>
      service_anis_recap.confirm({ room_uid, decision: 'confirm', recap_draft_version: 1, ...body }, host, database, send())
    await expect(confirm({ decisions: [{ text: 'We hire two people', span_ids: ['SG_404'] }] })).rejects.toBe(lib_error.recap_unbacked_line)
    await expect(confirm({ decisions: [{ text: 'We hire two people', span_ids: [] }] })).rejects.toBe(lib_error.recap_unbacked_line)
    await expect(confirm({ summary: [{ text: 'Nobody said this', span_ids: [] }] })).rejects.toBe(lib_error.recap_unbacked_line)
    // An action item the draft did not have has no phrase behind it.
    await expect(confirm({ action_items: [{ key: 'a9', text: 'New task', proposed_owner: null, due: null, keep: true }] })).rejects.toBe(lib_error.recap_unbacked_line)
    expect(await fixture.vault.recapDraft.findFirst()).toMatchObject({ recap_draft_status: 'draft', recap_draft_version: 1 })
  })
})

describe('service_anis_recap.export', () => {
  test('refused until the host confirms (red line: the host confirms before export)', async () => {
    await expect(service_anis_recap.export({ room_uid }, host, database, send())).rejects.toBe(lib_error.not_found)
    await draft()
    await expect(service_anis_recap.export({ room_uid }, host, database, send())).rejects.toBe(lib_error.recap_not_confirmed)
    await expect(service_anis_recap.export({ room_uid }, member, database, send())).rejects.toBe(lib_error.recap_not_confirmed)
    await service_anis_recap.confirm({ room_uid, decision: 'discard', recap_draft_version: 1 }, host, database, send())
    await expect(service_anis_recap.export({ room_uid }, host, database, send())).rejects.toBe(lib_error.recap_not_confirmed)
    expect(await fixture.vault.audit.count({ where: { audit_action: 'anis.recap.export' } })).toBe(0)
  })

  test('once confirmed: Markdown with the kept action items only, for any member, audited', async () => {
    await draft()
    await service_anis_recap.confirm(
      {
        room_uid,
        decision: 'confirm',
        recap_draft_version: 1,
        action_items: [
          { key: 'a1', text: 'Send the budget', proposed_owner: 2, due: 'Friday', keep: true },
          { key: 'a2', text: 'Book the room', proposed_owner: null, due: null, keep: false },
        ],
      },
      host,
      database,
      send(),
    )
    const { data } = await service_anis_recap.export({ room_uid }, member, database, send())
    expect(data.file_name).toBe(`recap-${room_uid}.md`)
    expect(data.markdown).toContain('# Plan: recap')
    expect(data.markdown).toContain('## Decisions\n\n- Budget approved')
    expect(data.markdown).toContain('- [ ] Send the budget (user 2), due Friday')
    expect(data.markdown).not.toContain('Book the room')
    expect(data.markdown).toContain('## Goals not covered\n\n- Roadmap dates')
    const audit = await fixture.vault.audit.findFirst({ where: { audit_action: 'anis.recap.export' } })
    expect(audit).toMatchObject({ user_id: 2 })
    expect(audit?.audit_metadata).toMatchObject({ agent: 'anis', recap_draft_version: 2, format: 'markdown' })
  })
})

describe('recap ready notice (guideline §6.1, §8.5)', () => {
  test('once the host decides, every member hears it on mawiid.anis.v1: ids and status only', async () => {
    await draft()
    broadcast.mockClear()
    await service_anis_recap.confirm({ room_uid, decision: 'confirm', recap_draft_version: 1 }, host, database, send())
    expect(broadcast).toHaveBeenCalledTimes(1)
    expect(broadcast).toHaveBeenCalledWith(
      room_uid,
      room_topic.anis,
      { type: 'anis.recap', room_uid, status: 'confirmed', recap_draft_version: 2 },
      ['user_1', 'user_2'],
    )
  })

  test('a LiveKit room that is gone does not fail the confirm', async () => {
    await draft()
    broadcast.mockRejectedValueOnce(new Error('room not found'))
    const result = await service_anis_recap.confirm({ room_uid, decision: 'discard', recap_draft_version: 1 }, host, database, send())
    expect(result.data.status).toBe('discarded')
  })
})
