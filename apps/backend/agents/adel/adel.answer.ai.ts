import type { create_database_client } from '@db/client.db'
import type { AdelFlag } from '@db/generated/tenant/client.ts'
import type { RedisClient } from 'bun'
import { lib_error } from '@lib/error.lib'
import { service_room_route } from '@module/main/participants/room-route.service'
import { service_vault_migration } from '@module/main/vault/vault-migration.service'
import type { room_vault } from '@module/main/participants/room.service'
import { ai_audit_append } from '@ai/audit.ai'
import type { adel_pack_loaded } from '@agents/adel/pack/pack.ai'

// Adel's answer when the router sends him a question ("are we compliant?", "are we allowed",
// "what did Adel flag", or his name). Book §7.2: he lists the open flags and the pack version,
// then the fixed line. No model: the answer is built from the saved flags only, so it can never
// say "compliant" or repeat a sensitive value (each note was checked when the flag was saved).

export const adel_answer_fixed_line = "This pack flags clauses; it does not certify. Certification stays with the customer's legal owner."
export const adel_answer_not_loaded = 'Pack not loaded: Adel writes no flags.'

const adel_severity_rank: Record<string, number> = { high: 0, watch: 1, info: 2 }

function adel_pack_line(packs: readonly adel_pack_loaded[]) {
  const names = packs.map((pack) => `${pack.pack_id} ${pack.pack_version}${pack.kept ? ' (previous good version: the new file was rejected)' : ''}`)
  return `Pack: ${names.join(', ')}.`
}

// One line per clause: severity, clause id, how many flags, and the latest note. A flag of
// another pack version than the loaded one says which.
export function adel_answer_text(flags: readonly AdelFlag[], packs: readonly adel_pack_loaded[] | null) {
  const lines = [packs ? adel_pack_line(packs) : adel_answer_not_loaded]
  const loaded = new Set((packs ?? []).map((pack) => `${pack.pack_id} ${pack.pack_version}`))
  const groups = new Map<string, AdelFlag[]>()
  for (const flag of flags) {
    const key = `${flag.adel_flag_pack_id} ${flag.adel_flag_pack_version} ${flag.adel_flag_clause_id}`
    groups.set(key, [...(groups.get(key) ?? []), flag])
  }
  const sorted = [...groups.values()].sort(
    (a, b) =>
      (adel_severity_rank[a[0]!.adel_flag_severity] ?? 3) - (adel_severity_rank[b[0]!.adel_flag_severity] ?? 3) ||
      a[0]!.adel_flag_clause_id.localeCompare(b[0]!.adel_flag_clause_id),
  )
  lines.push(flags.length ? `Open flags in this meeting: ${flags.length}.` : 'No open flags in this meeting.')
  for (const group of sorted) {
    const first = group[0]!
    const latest = group[group.length - 1]!
    const pack = `${first.adel_flag_pack_id} ${first.adel_flag_pack_version}`
    const from = loaded.has(pack) ? '' : ` (${pack})`
    lines.push(`- ${first.adel_flag_severity} ${first.adel_flag_clause_id}${from}, ${group.length}×: ${latest.adel_flag_note}`)
  }
  lines.push(adel_answer_fixed_line)
  return lines.join('\n')
}

// meeting_id is the room uid: only that room's flags are read. One audit row with ids only.
export async function adel_answer(
  room_uid: string,
  database: ReturnType<typeof create_database_client>,
  redis: RedisClient,
  packs: readonly adel_pack_loaded[] | null,
): Promise<{ text: string; flags: number } | null> {
  let vault: room_vault
  try {
    vault = await service_room_route.find(room_uid, database, redis)
  } catch (error) {
    if (error === lib_error.room_not_found) return null
    throw error
  }
  return await service_vault_migration.run(room_uid, database, async () => {
    const room = await vault.room.findFirst({ where: { room_uid } })
    if (!room) return null
    const flags = await vault.adelFlag.findMany({ where: { room_id: room.room_id }, orderBy: { adel_flag_id: 'asc' } })
    await ai_audit_append(vault, {
      room_id: room.room_id,
      room_uid,
      user_id: null,
      agent: 'adel',
      action: 'adel.answer',
      metadata: {
        flags: flags.length,
        packs: (packs ?? []).map((pack) => ({ pack_id: pack.pack_id, pack_version: pack.pack_version })),
        pack_loaded: Boolean(packs),
      },
    })
    return { text: adel_answer_text(flags, packs), flags: flags.length }
  })
}
