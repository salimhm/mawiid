import { afterAll, beforeAll, describe, expect, mock, spyOn, test } from 'bun:test'
import { RedisClient } from 'bun'
import type { create_database_client } from '@db/client.db'
import { create_test_vault } from '@db/test-vault.db'
import { lib_agents_alive_key, lib_room_stream_active_key, lib_room_stream_key } from '@lib/room-stream.lib'
import { service_room } from '@module/main/participants/room.service'
import { service_room_route } from '@module/main/participants/room-route.service'
import { service_anis } from '@module/tenant/anis/anis.service'
import { create_voice_loop } from '@agents/anis/voice/anis-voice-loop.ai'
import type { anis_voice_outcome } from '@agents/anis/voice/anis-voice.run.ai'

// POST /anis/ask → room stream → Voice loop → Qwen3 (a local OpenAI-compatible stand-in) →
// Citation Check → vault → the asker. Runs only with a disposable Redis database:
//   MAWIID_TEST_REDIS_URL=redis://localhost:6379/15 bun test agents/anis/voice/anis-voice-redis.test.ts
const url = process.env.MAWIID_TEST_REDIS_URL

describe.skipIf(!url)('Anis Voice on a real Redis', () => {
  const room_uid = crypto.randomUUID()
  const database = { main_db: { user: { findMany: mock(async () => []) } } } as unknown as ReturnType<typeof create_database_client>
  const authorize = spyOn(service_room, 'authorize')
  const route_find = spyOn(service_room_route, 'find')
  let redis: RedisClient
  let fixture: Awaited<ReturnType<typeof create_test_vault>>
  let server: ReturnType<typeof Bun.serve>

  beforeAll(async () => {
    server = Bun.serve({
      port: 0,
      async fetch(request) {
        const body = (await request.json()) as { messages: { role: string }[]; response_format?: { type: string } }
        const answered = body.messages.some((message) => message.role === 'tool') || body.response_format?.type === 'json_schema'
        const message = answered
          ? { role: 'assistant', content: JSON.stringify({ answer: 'Four minutes left.', span_ids: [], covered: [], uncovered: [], not_sure: [] }) }
          : { role: 'assistant', content: null, tool_calls: [{ id: 'c', type: 'function', function: { name: 'meeting_get_clock', arguments: '{}' } }] }
        return Response.json({ id: 'x', object: 'chat.completion', created: 0, model: 'm', choices: [{ index: 0, message, finish_reason: answered ? 'stop' : 'tool_calls' }], usage: { prompt_tokens: 1, completion_tokens: 1 } })
      },
    })
    process.env.MODEL_GATEWAY_URL = `http://127.0.0.1:${server.port}/v1`
    process.env.LOCAL_LLM_BASE_API_KEY = 'k'
    process.env.SERVED_MODEL_NAME = 'qwen3-30b-a3b'

    redis = new RedisClient(url!)
    fixture = await create_test_vault()
    const room = await fixture.vault.room.create({
      data: { room_uid, room_title: 'E2E', room_type: 'group', room_status: 'live', room_visibility: 'private', room_max_participants: 10, user_id: 1, room_started_at: new Date(Date.now() - 26 * 60_000) },
    })
    const member = await fixture.vault.roomMember.create({ data: { room_id: room.room_id, user_id: 2, room_member_role: 'member', room_member_status: 'active' } })
    await fixture.vault.roomBrief.create({ data: { room_id: room.room_id, user_id: 1, room_brief_goal: '', room_brief_minutes: 30 } })
    authorize.mockResolvedValue({ vault: fixture.vault, room, member } as never)
    route_find.mockResolvedValue(fixture.vault as never)
    await redis.send('SET', [lib_agents_alive_key, 'test', 'EX', '60'])
  })

  afterAll(async () => {
    authorize.mockRestore()
    route_find.mockRestore()
    server.stop(true)
    await redis.send('DEL', [lib_room_stream_key(room_uid), lib_agents_alive_key, `anis:ask:${room_uid}:2`])
    await redis.send('SREM', [lib_room_stream_active_key, room_uid])
    redis.close()
    await fixture.close()
  })

  test('a question asked over HTTP is answered and delivered to the asker', async () => {
    const asked = await service_anis.ask({ room_uid, question: 'How long is left?' }, { user_id: 2 }, database, redis)
    const delivered: anis_voice_outcome[] = []
    const loop = create_voice_loop(database, redis, {
      consumer: 'e2e',
      deliver: async (outcome) => {
        delivered.push(outcome)
      },
    })

    expect(await loop.tick()).toBe(1)

    expect(delivered).toEqual([
      {
        room_uid,
        anis_question_uid: asked.data.anis_question_uid,
        user_id: 2,
        status: 'answered',
        answer: { question_id: asked.data.anis_question_uid, answer: 'Four minutes left.', span_ids: [], covered: [], uncovered: [], not_sure: [] },
      },
    ])
    const found = await service_anis.ask_find({ room_uid, anis_question_uid: asked.data.anis_question_uid }, { user_id: 2 }, database, redis)
    expect(found.data.status).toBe('answered')
    // Read and acknowledged: a second pass does nothing.
    expect(await loop.tick()).toBe(0)
  })
})
