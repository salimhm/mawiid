import { Elysia } from 'elysia'
import { lib_jwt } from '@lib/jwt.lib'
import { lib_middleware_context } from '@lib/middleware.lib'
import { dto_anis } from '@module/tenant/anis/anis.dto'
import { service_anis } from '@module/tenant/anis/anis.service'

export const controller_anis = new Elysia({ prefix: '/anis' })
  .use(lib_middleware_context)
  .use(lib_jwt)
  .get(
    '/brief',
    async (context) => {
      const { payload, query, database, redis } = context

      return await service_anis.brief_find(query, payload, database, redis)
    },
    dto_anis.brief_find,
  )
  .post(
    '/ask',
    async (context) => {
      const { payload, body, database, redis } = context

      return await service_anis.ask(body, payload, database, redis)
    },
    dto_anis.ask,
  )
  .get(
    '/ask',
    async (context) => {
      const { payload, query, database, redis } = context

      return await service_anis.ask_find(query, payload, database, redis)
    },
    dto_anis.ask_find,
  )
  .put(
    '/brief',
    async (context) => {
      const { payload, body, database, redis } = context

      return await service_anis.brief_update(body, payload, database, redis)
    },
    dto_anis.brief_update,
  )
