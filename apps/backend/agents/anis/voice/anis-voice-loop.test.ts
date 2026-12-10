import { afterAll, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test'
import type { RedisClient } from 'bun'
import type { create_database_client } from '@db/client.db'
import { create_test_redis } from '@db/test-vault.db'
import { lib_room_stream_active_key } from '@lib/room-stream.lib'
import { ai_stream, type ai_stream_entry } from '@ai/stream.ai'
import * as run from '@agents/anis/voice/anis-voice.run.ai'
import { anis_voice_event, create_voice_loop, voice_concurrency } from '@agents/anis/voice/anis-voice-loop.ai'

const ensure_group = spyOn(ai_stream, 'ensure_group').mockResolvedValue(undefined)
const read = spyOn(ai_stream, 'read')
const ack = spyOn(ai_stream, 'ack').mockResolvedValue(undefined)
const answer = spyOn(run, 'anis_voice_answer')
afterAll(() => [ensure_group, read, ack, answer].forEach((spy) => spy.mockRestore()))

const room_uid = '00000000-0000-4000-8000-000000000008'
const database = {} as ReturnType<typeof create_database_client>
const question = (id: string, uid: string): ai_stream_entry => ({ id, type: 'anis.question', data: { room_uid, anis_question_uid: uid, user_id: 2 } })
const outcome = (uid: string) => ({
  room_uid,
  anis_question_uid: uid,
  user_id: 2,
  status: 'answered' as const,
  answer: { question_id: uid, answer: 'Yes.', span_ids: ['SG_1'], covered: [], uncovered: [], not_sure: [] },
})

let redis: ReturnType<typeof create_test_redis>

beforeEach(async () => {
  ;[ensure_group, read, ack, answer].forEach((spy) => spy.mockClear())
  read.mockResolvedValue([])
  answer.mockImplementation(async (_room, uid) => outcome(uid))
  redis = create_test_redis()
  await redis.redis.send('SADD', [lib_room_stream_active_key, room_uid])
})

describe('create_voice_loop', () => {
  test('answers the questions on the stream, delivers them, and acknowledges every entry', async () => {
    const deliver = mock(async () => true)
    const loop = create_voice_loop(database, redis.redis as unknown as RedisClient, { consumer: 'test', deliver })
    read.mockResolvedValueOnce([
      question('1-0', 'q1'),
      { id: '2-0', type: 'transcript.segment', data: {} },
      question('3-0', 'q2'),
    ])

    expect(await loop.tick()).toBe(2)

    expect(answer.mock.calls.map((call) => call[1])).toEqual(['q1', 'q2'])
    expect(deliver.mock.calls.map((call) => (call as unknown as [{ anis_question_uid: string }])[0].anis_question_uid)).toEqual(['q1', 'q2'])
    expect(ack).toHaveBeenCalledWith(expect.anything(), room_uid, 'anis_voice', ['1-0', '2-0', '3-0'])
  })

  test('at most three model calls at a time', async () => {
    let running = 0
    let peak = 0
    answer.mockImplementation(async (_room, uid) => {
      running++
      peak = Math.max(peak, running)
      await Bun.sleep(20)
      running--
      return outcome(uid)
    })
    const loop = create_voice_loop(database, redis.redis as unknown as RedisClient, { consumer: 'test', deliver: async () => true })
    read.mockResolvedValueOnce(Array.from({ length: 7 }, (_, index) => question(`${index}-0`, `q${index}`)))

    await loop.tick()

    expect(peak).toBe(voice_concurrency)
    expect(answer).toHaveBeenCalledTimes(7)
  })

  test('one failing question does not stop the others', async () => {
    answer.mockImplementationOnce(async () => {
      throw new Error('vault down')
    })
    const deliver = mock(async () => true)
    const error = spyOn(console, 'error').mockImplementation(() => undefined)
    const loop = create_voice_loop(database, redis.redis as unknown as RedisClient, { consumer: 'test', deliver })
    read.mockResolvedValueOnce([question('1-0', 'q1'), question('2-0', 'q2')])

    await loop.tick()

    expect(deliver).toHaveBeenCalledTimes(1)
    error.mockRestore()
  })
})

describe('anis_voice_event', () => {
  test('the answer event for the asker', () => {
    expect(anis_voice_event(outcome('q1'))).toEqual({
      type: 'anis.answer',
      room_uid,
      anis_question_uid: 'q1',
      status: 'answered',
      question_id: 'q1',
      answer: 'Yes.',
      span_ids: ['SG_1'],
      covered: [],
      uncovered: [],
      not_sure: [],
    })
  })
})
