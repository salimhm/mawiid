import { t } from 'elysia'
import { lib_dto_room_body } from '@lib/dto.lib'
import { room_socket_event } from '@contracts/room'

export const dto_event = {
  ticket: {
    response: t.Object({
      data: t.Object({
        ticket: t.String(),
        expires_in: t.Number(),
      }),
    }),
  },
  socket: {
    query: t.Object({
      ticket: t.String({ minLength: 1, maxLength: 64 }),
    }),
    body: t.Union([
      t.Literal('ping'),
      t.Object({
        type: t.Literal(room_socket_event.timer),
        data: t.Object({
          ...lib_dto_room_body,
        }),
      }),
    ]),
  },
}
