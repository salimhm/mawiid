import { Elysia } from 'elysia'

import { lib_jwt } from '@lib/jwt.lib'
import { dto_user } from '@module/main/user/user.dto'
import { service_user } from '@module/main/user/user.service'

export const controller_user = new Elysia({ prefix: '/user' })

  .use(lib_jwt)

  .get(
    '/me',
    async (context) => {
      const { payload, database } = context

      return await service_user.me(payload, database)
    },
    dto_user.me,
  )
  .patch(
    '/me',
    async (context) => {
      const { payload, body, database } = context

      return await service_user.update(body, payload, database)
    },
    dto_user.update,
  )
