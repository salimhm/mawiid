import type { RedisClient } from 'bun';
import type { Static } from 'elysia';
import type { create_database_client } from '@db/client.db';
import type { lib_dto_payload } from '@lib/dto.lib';
import type { enum_feedback_tag } from '@lib/enum.lib';
import { lib_error } from '@lib/error.lib';
import { lib_rate_limit } from '@lib/rate-limit.lib';
import { service_email } from '@module/main/email/email.service';
import type { dto_feedback } from '@module/main/feedback/feedback.dto';

const feedback_limit = 5;
const feedback_window_seconds = 3600;

const feedback_rating_label: Record<number, string> = {
  1: 'Poor',
  2: 'Fair',
  3: 'Good',
  4: 'Very good',
  5: 'Excellent',
};

const feedback_tag_label: Record<(typeof enum_feedback_tag)[number], string> = {
  audio_quality: 'Audio quality',
  video_quality: 'Video quality',
  connection_stability: 'Connection stability',
  live_translation: 'Live translation',
  screen_sharing: 'Screen sharing',
  easy_to_use: 'Easy to use',
};

export const service_feedback = {
  async create(
    body: Static<typeof dto_feedback.create.body>,
    payload: lib_dto_payload,
    database: ReturnType<typeof create_database_client>,
    redis: RedisClient,
  ): Promise<Static<typeof dto_feedback.create.response>> {
    await lib_rate_limit(
      redis,
      `feedback:${payload.user_id}`,
      feedback_limit,
      feedback_window_seconds,
    );
    const user = await database.main_db.user.findFirst({
      where: { user_id: payload.user_id, deleted_at: null },
      select: { user_first_name: true, user_last_name: true, user_email: true },
    });
    if (!user) throw lib_error.forbidden;
    const data = {
      feedback_rating: body.feedback_rating,
      feedback_tags: [...new Set(body.feedback_tags ?? [])],
      feedback_comment: body.feedback_comment?.trim() || null,
      room_uid: body.room_uid ?? null,
    };
    await service_email.create_feedback({
      user_id: payload.user_id,
      user_name: `${user.user_first_name} ${user.user_last_name}`.trim(),
      user_email: user.user_email,
      feedback_rating: data.feedback_rating,
      feedback_rating_label: feedback_rating_label[data.feedback_rating] ?? '',
      feedback_tags: data.feedback_tags.map((tag) => feedback_tag_label[tag]),
      feedback_comment: data.feedback_comment,
      room_uid: data.room_uid,
    });
    return { data };
  },
};
