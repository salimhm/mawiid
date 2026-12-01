import { Elysia } from 'elysia'

import { lib_middleware_context } from '@lib/middleware.lib'
import { dto_worker } from '@module/main/worker/worker.dto'
import { service_worker } from '@module/main/worker/worker.service'

export const controller_worker = new Elysia({ prefix: '/worker' })

  .use(lib_middleware_context)

  .post(
    '/heartbeat',
    async (context) => {
      const { body, headers, redis } = context
      return await service_worker.heartbeat(body, headers.authorization, redis)
    },
    dto_worker.heartbeat,
  )

  .get(
    '/health',
    async (context) => {
      const { headers, redis, status } = context
      const data = await service_worker.health(headers.authorization, redis)
      return data.healthy ? { data } : status(503, { data })
    },
    dto_worker.health,
  )
