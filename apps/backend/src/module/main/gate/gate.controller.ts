import { Elysia } from 'elysia'
import type { create_database_client } from '@db/client.db'
import { lib_error } from '@lib/error.lib'
import type { warehouse_client } from '@storage/warehouse.storage'
import { dto_gate } from '@module/main/gate/gate.dto'
import { service_gate, type gate_state } from '@module/main/gate/gate.service'

export const gate_middleware_context = new Elysia({ name: 'gate_middleware_context' })
  .decorate('database', null as unknown as ReturnType<typeof create_database_client>)
  .decorate('warehouse', null as warehouse_client | null)
  .decorate('gate', null as unknown as gate_state)

export const controller_gate = new Elysia({ prefix: '/gate' })
  .use(gate_middleware_context)
  .onBeforeHandle(({ headers, gate }) => {
    if (!service_gate.authorized(headers.authorization, gate)) throw lib_error.unauthorized
  })
  .get(
    '/status',
    (context) => {
      const { warehouse } = context

      return { data: service_gate.status(warehouse) }
    },
    dto_gate.status,
  )
  .post(
    '/propose',
    async (context) => {
      const { body, database, warehouse, gate } = context

      return { data: await service_gate.propose(body, database, warehouse, gate) }
    },
    dto_gate.propose,
  )
  .post(
    '/execute',
    async (context) => {
      const { body, database, warehouse, gate } = context

      return { data: await service_gate.execute(body, database, warehouse, gate) }
    },
    dto_gate.execute,
  )
