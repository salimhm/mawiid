import { Elysia } from 'elysia';

import { lib_jwt } from '@lib/jwt.lib';
import { dto_feedback } from '@module/main/feedback/feedback.dto';
import { service_feedback } from '@module/main/feedback/feedback.service';

export const controller_feedback = new Elysia({ prefix: '/feedback' })

  .use(lib_jwt)

  .post(
    '/',
    async (context) => {
      const { payload, body, database, redis } = context;

      return await service_feedback.create(body, payload, database, redis);
    },
    dto_feedback.create,
  );
