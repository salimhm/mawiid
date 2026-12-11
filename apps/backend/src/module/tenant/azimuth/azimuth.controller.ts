import { Elysia } from 'elysia'
import { lib_jwt } from '@lib/jwt.lib'
import { lib_middleware_context } from '@lib/middleware.lib'
import { dto_azimuth } from '@module/tenant/azimuth/azimuth.dto'
import { service_azimuth } from '@module/tenant/azimuth/azimuth.service'

export const controller_azimuth = new Elysia({ prefix: '/azimuth' })
  .use(lib_middleware_context)
  .use(lib_jwt)
  .post(
    '/ask',
    async (context) => {
      const { payload, body, database, redis } = context

      return await service_azimuth.ask(body, payload, database, redis)
    },
    dto_azimuth.ask,
  )
  .get(
    '/ask',
    async (context) => {
      const { payload, query, database, redis } = context

      return await service_azimuth.ask_find(query, payload, database, redis)
    },
    dto_azimuth.ask_find,
  )
