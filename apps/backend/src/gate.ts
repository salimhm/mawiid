import { create_database_client } from '@db/client.db'
import { lib_tenant_id } from '@lib/tenant.lib'
import { create_warehouse_client, warehouse_kind } from '@storage/warehouse.storage'
import { create_gate_app } from '@module/main/gate/gate.app'
import { create_gate_state } from '@module/main/gate/gate.service'

function gate_env() {
  const missing = ['AZIMUTH_WAREHOUSE_URL', 'GATE_SERVICE_TOKEN', 'TURSODB_URL'].filter((name) => !process.env[name]?.trim())
  if (missing.length) throw new Error(`Set ${missing.join(', ')} in .env.gate`)
  if (!warehouse_kind(process.env.AZIMUTH_WAREHOUSE_URL!)) throw new Error('AZIMUTH_WAREHOUSE_URL must be a postgres:// or sqlite: URL')
  if (process.env.GATE_SERVICE_TOKEN!.trim().length < 32) throw new Error('GATE_SERVICE_TOKEN must be at least 32 characters')
  return {
    tenant_id: lib_tenant_id(),
    token: process.env.GATE_SERVICE_TOKEN!.trim(),
    row_cap: Number(process.env.AZIMUTH_ROW_CAP) || undefined,
    timeout_ms: Number(process.env.AZIMUTH_GATE_TIMEOUT_MS) || undefined,
    port: Number(process.env.GATE_PORT) || 3100,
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
  const warehouse = create_warehouse_client()
  const gate = create_gate_state(env)
  const app = create_gate_app({ database, warehouse, gate }).listen({ port: env.port, hostname: env.hostname })
  console.log(`gate listening on http://${env.hostname}:${env.port} (${warehouse.kind} warehouse, cap ${gate.config.row_cap} rows, ${gate.config.timeout_ms} ms)`)
  const stop = () => {
    void app
      .stop()
      .then(async () => {
        await warehouse.close()
        await database.close()
      })
      .finally(() => process.exit())
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
}
