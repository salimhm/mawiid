// Import this first in a test: modules such as livekit.lib build their clients on import.
process.env.LIVEKIT_URL ||= 'http://localhost:7880'
process.env.LIVEKIT_API_KEY ||= 'test-key'
process.env.LIVEKIT_API_SECRET ||= 'test-secret-test-secret-test-secret'

import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PrismaLibSql } from '@prisma/adapter-libsql'
import { PrismaClient as TenantClient } from '@db/generated/tenant/client.ts'
import { apply_migration } from '@db/utils.db'

// Tests only: a real vault (SQLite file, every tenant migration applied) in a temp folder.
export async function create_test_vault() {
  const directory = await mkdtemp(join(tmpdir(), 'mawiid-vault-'))
  const url = `file:${join(directory, 'vault.db')}`
  await apply_migration(url, join(import.meta.dir, '../../prisma/tenant/migrations'), '')
  const vault = new TenantClient({ adapter: new PrismaLibSql({ url }) })
  return {
    vault,
    async close() {
      await vault.$disconnect()
      await rm(directory, { recursive: true, force: true })
    },
  }
}

// A Redis stand-in with the few commands the Clerk and the brief API use.
export function create_test_redis() {
  const strings = new Map<string, string>()
  const sets = new Map<string, Set<string>>()
  const calls: [string, string[]][] = []
  const send = async (command: string, args: string[]): Promise<unknown> => {
    calls.push([command, args])
    switch (command) {
      case 'SET': {
        const [key, value] = args as [string, string]
        if (args.includes('NX') && strings.has(key)) return null
        strings.set(key, value)
        return 'OK'
      }
      case 'EVAL': {
        const [, , key, owner] = args as [string, string, string, string]
        if (strings.get(key) !== owner) return 0
        strings.delete(key)
        return 1
      }
      case 'SADD': {
        const [key, ...members] = args as [string, ...string[]]
        const set = sets.get(key) ?? new Set<string>()
        members.forEach((member) => set.add(member))
        sets.set(key, set)
        return members.length
      }
      case 'SREM': {
        const [key, ...members] = args as [string, ...string[]]
        members.forEach((member) => sets.get(key)?.delete(member))
        return members.length
      }
      case 'SMEMBERS':
        return [...(sets.get(args[0]!) ?? [])]
      default:
        return 'OK'
    }
  }
  return {
    redis: { send, del: async (key: string) => Number(strings.delete(key)), exists: async (key: string) => strings.has(key) },
    strings,
    sets,
    calls,
  }
}
