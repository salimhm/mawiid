import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import type { RedisClient } from 'bun'
import { MockLanguageModelV3 } from 'ai/test'
import type { create_database_client } from '@db/client.db'
import type { Room } from '@db/generated/tenant/client.ts'
import { create_test_vault } from '@db/test-vault.db'
import { lib_anis_cues } from '@lib/anis-cues.lib'
import { lib_error } from '@lib/error.lib'
import { lib_agents_alive_key } from '@lib/room-stream.lib'
import { service_room } from '@module/main/participants/room.service'
import { service_anis_cues } from '@module/tenant/anis/anis-cues.service'
import { anis_cues_clean, anis_cues_from_title } from '@agents/anis/cues/anis-cues.agent'
import { create_cues_loop } from '@agents/anis/cues/anis-cues-loop.ai'

// The few Redis commands the request and its reply use.
function fake_redis(alive = true) {
  const keys = new Map<string, string>(alive ? [[lib_agents_alive_key, '1']] : [])
  const list: string[] = []
  const seen: string[] = []
  const redis = {
    exists: async (key: string) => keys.has(key),
    send: async (command: string, args: string[]) => {
      if (command === 'SET') {
        if (args.includes('NX') && keys.has(args[0]!)) return null
        keys.set(args[0]!, args[1]!)
        seen.push(args[1]!)
        return 'OK'
      }
      if (command === 'GETDEL') {
        const value = keys.get(args[0]!) ?? null
        keys.delete(args[0]!)
        return value
      }
      if (command === 'LPUSH') return list.unshift(args[1]!)
      if (command === 'RPOP') return list.pop() ?? null
      if (command === 'DEL') return keys.delete(args[0]!) ? 1 : 0
      return 1
    },
  } as unknown as RedisClient
  return { redis, keys, list, seen }
}

const model = (text: string) =>
  new MockLanguageModelV3({
    doGenerate: async () => ({ content: [{ type: 'text', text }], finishReason: { unified: 'stop', raw: 'stop' }, usage: { inputTokens: { total: 50, noCache: 50, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 20, text: 20, reasoning: 0 } }, warnings: [] }),
  } as never)

test('only cues the Clerk can use: short, once, not said in every meeting, not already there', () => {
  expect(anis_cues_clean(['DORA compliance', 'DORA', 'date', 'launch date', 'ب_nana'])).toEqual(['DORA', 'launch date'])
  expect(anis_cues_from_title('FX risks the CFO validated, NIS2 and +75 on 20 Nov 2026')).toEqual(['FX', 'NIS2', '75', '20'])
  expect(anis_cues_clean(['بَanana', 'soixante十五', '+75', 'l’équipe mobile', 'hors-site'])).toEqual(['+75', 'l’équipe mobile', 'hors-site'])
  // Two letters are too short for a word ("le"), not for an acronym.
  expect(anis_cues_clean(['le', 'FX', 'FX risk'])).toEqual(['FX'])
  // A cue the person has already hears the longer one.
  expect(anis_cues_clean(['FX risks', 'hedging'], 'FX')).toEqual(['hedging'])
  expect(anis_cues_clean(['Budget', 'budget', 'le coût', '“price”', 'project', 'réunion', 'the', '', 'how much money we will spend', 'a, b, costs', 'الميزانية', 'ميزانية', '75'], 'cost, Price')).toEqual(['Budget', 'le coût', 'costs', 'الميزانية', '75'])
})

describe('POST /anis/cues', () => {
  const room_uid = '00000000-0000-4000-8000-000000000031'
  const payload = { user_id: 2 }
  const authorize = spyOn(service_room, 'authorize')
  let fixture: Awaited<ReturnType<typeof create_test_vault>>
  let room: Room
  const database = {} as ReturnType<typeof create_database_client>
  beforeEach(async () => {
    fixture = await create_test_vault()
    room = await fixture.vault.room.create({ data: { room_uid, room_title: 'Plan', room_type: 'group', room_status: 'live', room_visibility: 'private', room_max_participants: 5, user_id: 1 } })
    authorize.mockReset()
    authorize.mockImplementation((async () => ({ vault: fixture.vault, room, member: {} })) as never)
  })
  afterEach(async () => await fixture.close())
  afterAll(() => authorize.mockRestore())

  // The agents service's loop beside the request.
  async function ask(body: { title: string; room_uid?: string }, text: string, fake = fake_redis()) {
    const loop = create_cues_loop(fake.redis, { model: model(text), model_id: 'test' })
    const pump = setInterval(() => void loop.tick(), 20)
    try {
      return await service_anis_cues.suggest(body, payload, database, fake.redis)
    } finally {
      clearInterval(pump)
    }
  }

  test('before the meeting: proposals, no room read, and the title does not stay in Redis', async () => {
    const fake = fake_redis()
    expect(await ask({ title: 'Secret merger budget' }, '{"cues":["budget","costs"]}', fake)).toEqual({ data: { cues: ['budget', 'costs'] } })
    expect(authorize).not.toHaveBeenCalled()
    expect([...fake.keys.values()].join()).not.toContain('Secret')
    expect(fake.list).toEqual([])
  })

  test('in a meeting: members only, with usage and audit in counts', async () => {
    await ask({ title: 'Secret merger budget', room_uid }, '{"cues":["budget","costs"]}')
    expect(await fixture.vault.aiUsage.findFirst()).toMatchObject({ ai_usage_profile: 'anis_cues', ai_usage_outcome: 'answered', ai_usage_tokens_in: 50, user_id: 2 })
    const audit = await fixture.vault.audit.findFirst()
    expect(audit).toMatchObject({ audit_action: 'anis.cues.suggest', audit_metadata: { outcome: 'answered', cues: 2 } })
    expect(JSON.stringify(audit)).not.toMatch(/Secret|costs/)
    authorize.mockRejectedValueOnce(lib_error.forbidden as never)
    await expect(ask({ title: 'Budget', room_uid }, '{"cues":["x"]}')).rejects.toBe(lib_error.forbidden)
  })

  test('no agents service, prose instead of JSON, or two at once: refused, nothing invented', async () => {
    await expect(ask({ title: 'Budget' }, '{"cues":["x"]}', fake_redis(false))).rejects.toBe(lib_error.agents_unavailable)
    const error = spyOn(console, 'error').mockImplementation(() => undefined)
    await expect(ask({ title: 'Budget' }, 'Sure! Here are some cues')).rejects.toBe(lib_error.agents_unavailable)
    error.mockRestore()
    const fake = fake_redis()
    const first = ask({ title: 'Budget' }, '{"cues":["budget"]}', fake)
    await Bun.sleep(1)
    await expect(service_anis_cues.suggest({ title: 'Venue' }, payload, database, fake.redis)).rejects.toBe(lib_error.too_many_requests)
    await first
  })

  test('no reply in time: null, and the title is taken back', async () => {
    const fake = fake_redis()
    expect(await lib_anis_cues.ask(fake.redis, { title: 'Budget', goal: '', kept: '' }, 150)).toBeNull()
    expect([...fake.keys.values()].join()).not.toContain('Budget')
  })
})
