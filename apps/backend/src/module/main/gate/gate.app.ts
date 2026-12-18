import { Elysia } from 'elysia'
import type { create_database_client } from '@db/client.db'
import { lib_middleware_error } from '@lib/middleware.lib'
import type { warehouse_client } from '@storage/warehouse.storage'
import { controller_gate } from '@module/main/gate/gate.controller'
import type { gate_state } from '@module/main/gate/gate.service'

export function create_gate_app(context: { database: ReturnType<typeof create_database_client>; warehouse: warehouse_client | null; gate: gate_state }) {
  return new Elysia()
    .decorate('database', context.database)
    .decorate('warehouse', context.warehouse)
    .decorate('gate', context.gate)
    .use(lib_middleware_error)
    .get('/health', () => ({ status: 'ok' }))
    .use(controller_gate)
}
