import { Elysia } from 'elysia'

import { lib_jwt } from '@lib/jwt.lib'
import { lib_middleware_context } from '@lib/middleware.lib'
import { dto_event } from '@module/main/participants/event.dto'
import { event_user_topic, service_event } from '@module/main/participants/event.service'
import { service_room_timer } from '@module/main/participants/room-timer.service'

const controller_event_socket = new Elysia()

  .use(lib_middleware_context)

  .resolve(async (context) => {
    const { query, redis } = context

    return { user_id: await service_event.open(String(query.ticket ?? ''), redis) }
  })

  .ws('/ws', {
    ...dto_event.socket,
    open(ws) {
      const { user_id } = ws.data
      if (!user_id) return ws.close(4401, 'invalid-ticket')
      ws.subscribe(event_user_topic(user_id))
    },
    async message(ws, message) {
      const { user_id, database, redis } = ws.data
      if (message === 'ping') return ws.send('pong')
      if (!user_id) return
      ws.send(await service_room_timer.find(message.data.room_uid, { user_id }, database, redis))
    },
  })

export const controller_event = new Elysia({ prefix: '/event' })

  .use(controller_event_socket)

  .use(lib_middleware_context)

  .use(lib_jwt)

  .post(
    '/ticket',
    async (context) => {
      const { payload, redis } = context

      return await service_event.ticket(payload, redis)
    },
    dto_event.ticket,
  )
