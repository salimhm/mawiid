import { SQL } from 'bun'

export type warehouse_value = string | number | null
export type warehouse_client = {
  kind: 'postgres' | 'sqlite'
  query(text: string, params: warehouse_value[], timeout_ms: number): Promise<Record<string, unknown>[]>
  close(): Promise<void>
}

export function warehouse_kind(url: string) {
  if (/^postgres(?:ql)?:\/\//i.test(url)) return 'postgres' as const
  if (/^(?:sqlite:|file:)/i.test(url)) return 'sqlite' as const
  return null
}

export function create_warehouse_client(url: string, username = '', password = ''): warehouse_client {
  const kind = warehouse_kind(url)
  if (!kind) throw new Error('WAREHOUSE_URL must be a postgres:// or sqlite: URL')
  const connection_url = new URL(url)
  if (kind === 'postgres') {
    if (username) connection_url.username = username
    if (password) connection_url.password = password
  }
  const sql = new SQL(connection_url.href)
  if (kind === 'postgres') {
    return {
      kind,
      async query(text, params, timeout_ms) {
        return await sql.begin(async (transaction) => {
          await transaction.unsafe('SET TRANSACTION READ ONLY')
          await transaction.unsafe(`SET LOCAL statement_timeout = ${Math.max(1, Math.trunc(timeout_ms))}`)
          return [...(await transaction.unsafe(text, params))]
        })
      },
      async close() {
        await sql.close()
      },
    }
  }
  const ready = sql.unsafe('PRAGMA query_only = ON')
  return {
    kind,
    async query(text, params) {
      await ready
      return [...(await sql.unsafe(text, params))]
    },
    async close() {
      await sql.close()
    },
  }
}
