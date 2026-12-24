// Import this first in a test: modules such as livekit.lib build their clients on import.
process.env.LIVEKIT_URL ||= 'http://localhost:7880'
process.env.LIVEKIT_API_KEY ||= 'test-key'
process.env.LIVEKIT_API_SECRET ||= 'test-secret-test-secret-test-secret'
// Every AI record carries tenant_id (architecture §8).
process.env.MAWIID_TENANT_ID ||= 'test-tenant'

import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PrismaLibSql } from '@prisma/adapter-libsql'
import { PrismaClient as MainClient } from '@db/generated/main/client.ts'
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

export async function create_test_main_db() {
  const directory = await mkdtemp(join(tmpdir(), 'mawiid-main-'))
  const url = `file:${join(directory, 'main.db')}`
  await apply_migration(url, join(import.meta.dir, '../../prisma/main/migrations'), '')
  const main_db = new MainClient({ adapter: new PrismaLibSql({ url }) })
  return {
    main_db,
    async close() {
      await main_db.$disconnect()
      await rm(directory, { recursive: true, force: true })
    },
  }
}

// A Redis stand-in with the few commands the Clerk and the brief API use.
export function create_test_redis() {
  const strings = new Map<string, string>()
  const sets = new Map<string, Set<string>>()
  const zsets = new Map<string, Map<string, number>>()
  const hashes = new Map<string, Map<string, number>>()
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
      case 'ZADD': {
        const [key, score, member] = args as [string, string, string]
        const zset = zsets.get(key) ?? new Map<string, number>()
        zset.set(member, Number(score))
        zsets.set(key, zset)
        return 1
      }
      case 'ZRANGEBYSCORE': {
        const [key, min, max, , offset, count] = args as [string, string, string, string?, string?, string?]
        const low = min === '-inf' ? -Infinity : Number(min)
        const high = max === '+inf' ? Infinity : Number(max)
        const members = [...(zsets.get(key) ?? new Map<string, number>())]
          .filter(([, score]) => score >= low && score <= high)
          .sort((a, b) => a[1] - b[1])
          .map(([member]) => member)
        return offset === undefined ? members : members.slice(Number(offset), Number(offset) + Number(count))
      }
      case 'ZREM':
        return Number(zsets.get(args[0]!)?.delete(args[1]!) ?? false)
      case 'HINCRBY': {
        const [key, field, by] = args as [string, string, string]
        const hash = hashes.get(key) ?? new Map<string, number>()
        hash.set(field, (hash.get(field) ?? 0) + Number(by))
        hashes.set(key, hash)
        return hash.get(field)
      }
      case 'HSET': {
        const [key, field, value] = args as [string, string, string]
        const hash = hashes.get(key) ?? new Map<string, number>()
        hash.set(field, Number(value))
        hashes.set(key, hash)
        return 1
      }
      case 'HVALS':
        return [...(hashes.get(args[0]!)?.values() ?? [])].map(String)
      case 'HDEL':
        return Number(hashes.get(args[0]!)?.delete(args[1]!) ?? false)
      case 'DEL':
        return Number(strings.delete(args[0]!))
      default:
        return 'OK'
    }
  }
  return {
    redis: {
      send,
      del: async (key: string) => Number(strings.delete(key) || hashes.delete(key)),
      exists: async (key: string) => strings.has(key),
    },
    strings,
    sets,
    zsets,
    hashes,
    calls,
  }
}
