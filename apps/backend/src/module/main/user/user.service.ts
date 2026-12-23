import type { Static } from 'elysia'
import type { create_database_client } from '@db/client.db'
import type { lib_dto_payload } from '@lib/dto.lib'
import { lib_error } from '@lib/error.lib'
import type { dto_user } from '@module/main/user/user.dto'

type user_view = Static<typeof dto_user.me.response>['data']

// The same fields a sign-in returns: never the password hash or the session version.
const user_select = {
  user_id: true,
  user_phone: true,
  user_username: true,
  user_email: true,
  user_email_verified_at: true,
  user_first_name: true,
  user_last_name: true,
  user_image: true,
  user_language: true,
  created_at: true,
} as const

// Your own account, for the profile page. Only ever the signed-in user: there is no way to read
// or change someone else's. The meeting history is GET /anis/meetings.
export const service_user = {
  async me(payload: lib_dto_payload, database: ReturnType<typeof create_database_client>): Promise<{ data: user_view }> {
    const user = await database.main_db.user.findFirst({
      where: { user_id: payload.user_id, deleted_at: null },
      select: user_select,
    })
    if (!user) throw lib_error.user_not_found
    return { data: user }
  },

  // Name and caption language only. Username, email and phone are how a person signs in, so
  // they are not changed here; the password goes through the emailed reset link.
  async update(
    body: Static<typeof dto_user.update.body>,
    payload: lib_dto_payload,
    database: ReturnType<typeof create_database_client>,
  ): Promise<{ data: user_view }> {
    const data = {
      ...(body.user_first_name !== undefined && { user_first_name: body.user_first_name.trim() }),
      ...(body.user_last_name !== undefined && { user_last_name: body.user_last_name.trim() }),
      ...(body.user_language !== undefined && { user_language: body.user_language }),
    }
    if (!Object.keys(data).length) throw lib_error.validation_error
    const current = await database.main_db.user.findFirst({
      where: { user_id: payload.user_id, deleted_at: null },
      select: { user_id: true },
    })
    if (!current) throw lib_error.user_not_found
    const user = await database.main_db.user.update({
      where: { user_id: current.user_id },
      data,
      select: user_select,
    })
    return { data: user }
  },
}
