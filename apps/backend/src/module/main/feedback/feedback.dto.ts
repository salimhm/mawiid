import { t } from 'elysia';
import { enum_feedback_tag } from '@lib/enum.lib';

export const dto_schema_feedback = t.Object({
  feedback_rating: t.Integer({ minimum: 1, maximum: 5 }),
  feedback_tags: t.Array(t.UnionEnum(enum_feedback_tag)),
  feedback_comment: t.Nullable(t.String()),
  room_uid: t.Nullable(t.String()),
});

export const dto_feedback = {
  create: {
    body: t.Object({
      feedback_rating: t.Integer({ minimum: 1, maximum: 5 }),
      feedback_tags: t.Optional(
        t.Array(t.UnionEnum(enum_feedback_tag), {
          maxItems: enum_feedback_tag.length,
        }),
      ),
      feedback_comment: t.Optional(t.String({ maxLength: 500 })),
      room_uid: t.Optional(t.String({ format: 'uuid' })),
    }),
    response: t.Object({
      data: dto_schema_feedback,
    }),
  },
};
