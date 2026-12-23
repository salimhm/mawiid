import { Elysia } from 'elysia'
import { lib_jwt } from '@lib/jwt.lib'
import { lib_middleware_context } from '@lib/middleware.lib'
import { dto_adel } from '@module/tenant/adel/adel.dto'
import { service_adel } from '@module/tenant/adel/adel.service'

export const controller_adel = new Elysia({ prefix: '/adel' })
  .use(lib_middleware_context)
  .use(lib_jwt)
  .get(
    '/flag',
    async (context) => {
      const { payload, query, database, redis } = context

      return await service_adel.flag_find(query, payload, database, redis)
    },
    dto_adel.flag_find,
  )
