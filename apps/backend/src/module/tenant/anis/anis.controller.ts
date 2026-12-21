import { Elysia } from 'elysia'
import { lib_jwt } from '@lib/jwt.lib'
import { lib_middleware_context } from '@lib/middleware.lib'
import { dto_anis } from '@module/tenant/anis/anis.dto'
import { service_anis } from '@module/tenant/anis/anis.service'
import { service_anis_cues } from '@module/tenant/anis/anis-cues.service'
import { service_anis_recap } from '@module/tenant/anis/anis-recap.service'
import { service_anis_meetings } from '@module/tenant/anis/anis-meetings.service'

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
  .post(
    '/cues',
    async (context) => {
      const { payload, body, database, redis } = context

      return await service_anis_cues.suggest(body, payload, database, redis)
    },
    dto_anis.cues,
  )
  .get(
    '/ask',
    async (context) => {
      const { payload, query, database, redis } = context

      return await service_anis.ask_find(query, payload, database, redis)
    },
    dto_anis.ask_find,
  )
  .get(
    '/recap',
    async (context) => {
      const { payload, query, database, redis } = context

      return await service_anis_recap.find(query, payload, database, redis)
    },
    dto_anis.recap_find,
  )
  .get(
    '/meetings',
    async (context) => {
      const { payload, query, database, redis } = context

      return await service_anis_meetings.find(query, payload, database, redis)
    },
    dto_anis.meetings,
  )
  .get(
    '/recap/export',
    async (context) => {
      const { payload, query, database, redis } = context

      return await service_anis_recap.export(query, payload, database, redis)
    },
    dto_anis.recap_export,
  )
  .post(
    '/recap/confirm',
    async (context) => {
      const { payload, body, database, redis } = context

      return await service_anis_recap.confirm(body, payload, database, redis)
    },
    dto_anis.recap_confirm,
  )
  .get(
    '/brief/private',
    async (context) => {
      const { payload, query, database, redis } = context

      return await service_anis.private_brief_find(query, payload, database, redis)
    },
    dto_anis.private_brief_find,
  )
  .put(
    '/brief/private',
    async (context) => {
      const { payload, body, database, redis } = context

      return await service_anis.private_brief_update(body, payload, database, redis)
    },
    dto_anis.private_brief_update,
  )
  .put(
    '/brief',
    async (context) => {
      const { payload, body, database, redis } = context

      return await service_anis.brief_update(body, payload, database, redis)
    },
    dto_anis.brief_update,
  )
