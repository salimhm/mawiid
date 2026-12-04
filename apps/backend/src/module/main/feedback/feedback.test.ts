import { afterEach, describe, expect, mock, spyOn, test } from 'bun:test';
import type { RedisClient } from 'bun';
import { Elysia } from 'elysia';
import type { create_database_client } from '@db/client.db';
import { lib_error } from '@lib/error.lib';
import { service_email } from '@module/main/email/email.service';
import { dto_feedback } from '@module/main/feedback/feedback.dto';
import { service_feedback } from '@module/main/feedback/feedback.service';

const room_uid = '00000000-0000-4000-8000-000000000001';
const payload = { user_id: 12 };

function create_fixture(hits = 1, user: unknown = {
  user_first_name: 'Sara',
  user_last_name: 'Alaoui',
  user_email: 'sara@example.com',
}) {
  const redis = {
    set: mock(async () => 'OK'),
    incr: mock(async () => hits),
  } as unknown as RedisClient;
  const find_user = mock(async (_query: unknown) => user);
  const database = {
    main_db: { user: { findFirst: find_user } },
  } as unknown as ReturnType<typeof create_database_client>;
  const send = spyOn(service_email, 'create_feedback').mockResolvedValue({ message_id: 'sent' });
  return { redis, database, find_user, send };
}

afterEach(() => mock.restore());

const validator = new Elysia().post('/', () => 'ok', { body: dto_feedback.create.body });

async function validate(body: unknown) {
  const response = await validator.handle(new Request('http://localhost/', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }));
  return response.status;
}

describe('dto_feedback.create', () => {
  test('accepts a full feedback body', async () => {
    expect(await validate({
      feedback_rating: 4,
      feedback_tags: ['audio_quality', 'live_translation'],
      feedback_comment: 'Great call',
      room_uid,
    })).toBe(200);
  });

  test.each([
    { feedback_rating: 0 },
    { feedback_rating: 6 },
    { feedback_rating: 3.5 },
    { feedback_rating: 4, feedback_tags: ['unknown'] },
    { feedback_rating: 4, feedback_comment: 'x'.repeat(501) },
    { feedback_rating: 4, room_uid: 'not-a-room' },
  ])('rejects %o', async (body) => {
    expect(await validate(body)).toBe(422);
  });
});

describe('service_feedback.create', () => {
  test('emails the feedback with the user details and readable labels', async () => {
    const { redis, database, send } = create_fixture();

    const result = await service_feedback.create({
      feedback_rating: 4,
      feedback_tags: ['audio_quality', 'live_translation', 'audio_quality'],
      feedback_comment: '  Great call  ',
      room_uid,
    }, payload, database, redis);

    expect(result.data).toEqual({
      feedback_rating: 4,
      feedback_tags: ['audio_quality', 'live_translation'],
      feedback_comment: 'Great call',
      room_uid,
    });
    expect(send).toHaveBeenCalledWith({
      user_id: 12,
      user_name: 'Sara Alaoui',
      user_email: 'sara@example.com',
      feedback_rating: 4,
      feedback_rating_label: 'Very good',
      feedback_tags: ['Audio quality', 'Live translation'],
      feedback_comment: 'Great call',
      room_uid,
    });
  });

  test('sends a rating alone', async () => {
    const { redis, database, send } = create_fixture();

    const result = await service_feedback.create({ feedback_rating: 2, feedback_comment: '   ' }, payload, database, redis);

    expect(result.data).toEqual({ feedback_rating: 2, feedback_tags: [], feedback_comment: null, room_uid: null });
    expect(send.mock.calls[0]![0]).toMatchObject({ feedback_rating_label: 'Fair', feedback_tags: [], feedback_comment: null });
  });

  test('limits each user to 5 feedbacks per hour', async () => {
    const { redis, database, send } = create_fixture(6);

    await expect(service_feedback.create({ feedback_rating: 5 }, payload, database, redis)).rejects.toBe(lib_error.too_many_requests);
    expect(send).not.toHaveBeenCalled();
  });

  test('rejects a deleted user', async () => {
    const { redis, database, send } = create_fixture(1, null);

    await expect(service_feedback.create({ feedback_rating: 5 }, payload, database, redis)).rejects.toBe(lib_error.forbidden);
    expect(send).not.toHaveBeenCalled();
  });

  test('reports a mail failure', async () => {
    const { redis, database, send } = create_fixture();
    send.mockRejectedValue(lib_error.email_unavailable);

    await expect(service_feedback.create({ feedback_rating: 5 }, payload, database, redis)).rejects.toBe(lib_error.email_unavailable);
  });
});
