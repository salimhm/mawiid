import { createPublicKey, verify, type KeyObject } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { lib_error } from '@lib/error.lib'
import {
  enum_adel_pack,
  enum_adel_pack_ready,
  schema_adel_pack,
  type type_adel_clause,
  type type_adel_pack,
  type type_adel_pack_name,
} from '@agents/constant/types'

// The pack loader (guideline §6.2). A pack is one JSON file, <name>.json, with its Ed25519
// signature next to it, <name>.json.sig (base64, over the file's exact bytes). Packs come from
// a read-only folder: ADEL_PACKS_DIR (the /packs volume in production), else the test packs
// in agents/adel/packs. Agents only read packs: nothing here writes or swaps one (red line 9).
//
// A signature that does not verify is a hard stop. Without a public key (ADEL_PACK_PUBLIC_KEY),
// packs load unsigned in dev only; anywhere else that is a hard stop too.

export type adel_pack_loaded = type_adel_pack & {
  // gdpr, dora, nis2, or custom.<tenant> for a client overlay.
  name: type_adel_pack_name | `custom.${string}`
  signature: 'verified' | 'unsigned_dev'
}

type adel_pack_options = {
  dir?: string
  // PEM (SPKI) or base64 DER. A PEM written on one line with \n escapes is accepted.
  public_key?: string
  env?: string
}

export function adel_packs_dir() {
  return process.env.ADEL_PACKS_DIR?.trim() || join(import.meta.dir, '..', 'packs')
}

function adel_public_key(raw: string): KeyObject {
  const text = raw.trim().replace(/\\n/g, '\n')
  if (text.startsWith('-----BEGIN')) return createPublicKey(text)
  return createPublicKey({ key: Buffer.from(text, 'base64'), format: 'der', type: 'spki' })
}

async function adel_read(path: string) {
  try {
    return await readFile(path)
  } catch (error) {
    if ((error as { code?: string })?.code === 'ENOENT') return null
    throw error
  }
}

export async function adel_pack_load(name: string, options: adel_pack_options = {}): Promise<adel_pack_loaded> {
  if (!(enum_adel_pack as readonly string[]).includes(name)) throw lib_error.adel_pack_unknown
  if (!(enum_adel_pack_ready as readonly string[]).includes(name)) throw lib_error.adel_pack_not_available
  return await adel_pack_file(name as type_adel_pack_name, `pack.${name}`, options)
}

// A client's own clauses (architecture §5.2): pack.custom.<tenant>, in custom.<tenant>.json,
// signed like the templates. The tenant admin approves it by signing it and naming it in
// ADEL_PACK_OVERLAY; Adel only reads it and cannot write it.
export async function adel_overlay_load(tenant: string, options: adel_pack_options = {}): Promise<adel_pack_loaded> {
  if (!/^[a-z0-9_]{1,40}$/.test(tenant)) throw lib_error.adel_pack_unknown
  return await adel_pack_file(`custom.${tenant}`, `pack.custom.${tenant}`, options)
}

async function adel_pack_file(pack_name: adel_pack_loaded['name'], pack_id: string, options: adel_pack_options): Promise<adel_pack_loaded> {
  const file = join(options.dir ?? adel_packs_dir(), `${pack_name}.json`)

  const body = await adel_read(file)
  if (!body) throw lib_error.adel_pack_missing

  const key_text = options.public_key ?? process.env.ADEL_PACK_PUBLIC_KEY
  let signature: adel_pack_loaded['signature']
  if (key_text?.trim()) {
    const signed = await adel_read(`${file}.sig`)
    let valid = false
    try {
      valid = Boolean(signed) && verify(null, body, adel_public_key(key_text), Buffer.from(signed!.toString('utf8').trim(), 'base64'))
    } catch {
      valid = false
    }
    if (!valid) throw lib_error.adel_pack_signature_invalid
    signature = 'verified'
  } else if ((options.env ?? process.env.ENV) === 'dev') {
    signature = 'unsigned_dev'
  } else {
    throw lib_error.adel_pack_signature_invalid
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(body.toString('utf8'))
  } catch {
    throw lib_error.adel_pack_invalid
  }
  const pack = schema_adel_pack.safeParse(parsed)
  // The file name and the pack it holds must agree: gdpr.json holds pack.gdpr.
  if (!pack.success || pack.data.pack_id !== pack_id) throw lib_error.adel_pack_invalid
  return { ...pack.data, name: pack_name, signature }
}

// The packs this install selected (guideline §6.2: a tenant setting). ADEL_PACKS lists them,
// comma-separated (gdpr by default); ADEL_PACK_OVERLAY names the approved client overlay, if
// any. Clause ids must be unique across them, so a flag's clause_id names one clause only.
export async function adel_pack_selection(
  options: adel_pack_options & { packs?: string; overlay?: string } = {},
): Promise<adel_pack_loaded[]> {
  const names = (options.packs ?? process.env.ADEL_PACKS ?? 'gdpr')
    .split(',')
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean)
  const loaded = await Promise.all([...new Set(names)].map((name) => adel_pack_load(name, options)))
  const overlay = (options.overlay ?? process.env.ADEL_PACK_OVERLAY ?? '').trim().toLowerCase()
  if (overlay) loaded.push(await adel_overlay_load(overlay, options))
  const clause_ids = loaded.flatMap((pack) => pack.clauses.map((clause) => clause.clause_id))
  if (new Set(clause_ids).size !== clause_ids.length) throw lib_error.adel_pack_invalid
  return loaded
}

// A clause with the pack it comes from: a flag cites the pack id and version of its clause.
export type adel_clause_ref = type_adel_clause & { pack_id: string; pack_version: string }

// The clauses of the loaded packs that name one of these detectors (what policy_list_clauses
// returns), in pack order.
export function adel_pack_clauses(packs: readonly type_adel_pack[], detector_ids: readonly string[]): adel_clause_ref[] {
  return packs.flatMap((pack) =>
    pack.clauses
      .filter((clause) => clause.detectors.some((detector) => detector_ids.includes(detector)))
      .map((clause) => ({ ...clause, pack_id: pack.pack_id, pack_version: pack.pack_version })),
  )
}
