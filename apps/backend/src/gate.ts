import { create_database_client } from '@db/client.db'
import { lib_tenant_id } from '@lib/tenant.lib'
import { create_warehouse_client, warehouse_kind } from '@storage/warehouse.storage'
import { create_gate_app } from '@module/main/gate/gate.app'
import { create_gate_state } from '@module/main/gate/gate.service'

function gate_env() {
  const required = process.env.DATABASE_URL?.trim() ? ['GATE_SERVICE_TOKEN'] : ['GATE_SERVICE_TOKEN', 'TURSODB_URL']
  const missing = required.filter((name) => !process.env[name]?.trim())
  if (missing.length) throw new Error(`Set ${missing.join(', ')} in .env.gate`)
  const warehouse_url = process.env.WAREHOUSE_URL?.trim() ?? ''
  if (warehouse_url && !warehouse_kind(warehouse_url)) throw new Error('WAREHOUSE_URL must be a postgres:// or sqlite: URL')
  if (process.env.GATE_SERVICE_TOKEN!.trim().length < 32) throw new Error('GATE_SERVICE_TOKEN must be at least 32 characters')
  return {
    tenant_id: lib_tenant_id(),
    token: process.env.GATE_SERVICE_TOKEN!.trim(),
    warehouse_url,
    warehouse_user: process.env.WAREHOUSE_USER?.trim() ?? '',
    warehouse_password: process.env.WAREHOUSE_PASSWORD ?? '',
    row_cap: Number(process.env.AZIMUTH_ROW_CAP) || undefined,
    timeout_ms: Number(process.env.AZIMUTH_GATE_TIMEOUT_MS) || undefined,
    port: Number(process.env.GATE_PORT) || 8082,
    hostname: process.env.GATE_HOST || '127.0.0.1',
  }
}

if (import.meta.main) {
  let env: ReturnType<typeof gate_env>
  try {
    env = gate_env()
  } catch (error) {
    console.error('gate not started:', error instanceof Error ? error.message : (error as { code?: string })?.code ?? error)
    process.exit(1)
  }
  const database = create_database_client()
  const warehouse = env.warehouse_url ? create_warehouse_client(env.warehouse_url, env.warehouse_user, env.warehouse_password) : null
  const gate = create_gate_state(env)
  const app = create_gate_app({ database, warehouse, gate }).listen({ port: env.port, hostname: env.hostname })
  const source = warehouse ? `${warehouse.kind} warehouse` : 'no warehouse: every question gets gate_unconfigured'
  console.log(`gate listening on http://${env.hostname}:${env.port} (${source}, cap ${gate.config.row_cap} rows, ${gate.config.timeout_ms} ms)`)
  const stop = () => {
    void app
      .stop()
      .then(async () => {
        await warehouse?.close()
        await database.close()
      })
      .finally(() => process.exit())
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
}
