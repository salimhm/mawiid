import { t } from 'elysia'
import { dto_schema_auth_user } from '@module/main/auth/auth.dto'

// The caption languages a person can pick, the same list as the meeting's language menu
// (frontend MeetControls.jsx) and the languages the caption worker has switched on.
export const enum_user_language = ['en', 'fr', 'ar', 'ar-MA'] as const

// A name must contain something other than spaces; the service trims it.
const dto_user_name = (label: string) =>
  t.String({ minLength: 1, maxLength: 64, pattern: '\\S', error: `${label} must contain 1–64 characters.` })

export const dto_user = {
  me: {
    response: t.Object({ data: dto_schema_auth_user }),
  },
  update: {
    body: t.Object(
      {
        user_first_name: t.Optional(dto_user_name('First name')),
        user_last_name: t.Optional(dto_user_name('Last name')),
        // A pattern, not t.UnionEnum: Elysia fills a missing UnionEnum with its first value, which
        // would reset the language to English on every name change.
        user_language: t.Optional(
          t.String({ pattern: `^(${enum_user_language.join('|')})$`, error: 'Choose a caption language from the list.' }),
        ),
      },
      // Other fields are dropped; an empty change is refused by the service.
      { additionalProperties: false },
    ),
    response: t.Object({ data: dto_schema_auth_user }),
  },
}
