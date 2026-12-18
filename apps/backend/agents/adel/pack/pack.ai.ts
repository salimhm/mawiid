import { createPublicKey, verify, type KeyObject } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { lib_error, type lib_error_value } from '@lib/error.lib'
import {
  adel_term_detector,
  enum_adel_pack,
  enum_adel_pack_ready,
  schema_adel_pack,
  type type_adel_clause,
  type type_adel_pack,
  type type_adel_pack_name,
} from '@agents/constant/types'

// The pack loader (guideline §6.2, book §12). A pack is one JSON file, <name>.json, with its
// Ed25519 signature next to it, <name>.json.sig, over the file's exact bytes: the 64 raw bytes
// `openssl pkeyutl -sign -rawin` writes, or the same in base64. Packs come from
// a read-only folder: ADEL_PACKS_DIR (the /packs volume in production), else the test packs
// in agents/adel/packs. Agents only read packs: nothing here writes or swaps one (red line 9).
//
// A file that does not verify is never loaded. Without a public key (ADEL_PACK_PUBLIC_KEY),
// packs load unsigned in dev only; anywhere else that is refused too.
//
// The previous good pack (book §7.2): each pack that verifies is copied, with its signature, to
// ADEL_PACK_GOOD_DIR (/data/adel-packs in compose, a writable volume). When a new file is
// rejected (bad signature, missing, invalid), Adel loads that copy instead, after verifying it
// again with the same public key, and the pack is marked `kept` with the reason, for the
// adel.pack.rejected audit row. With no good copy, the pack is not loaded and Adel writes no flags.

export type adel_pack_loaded = type_adel_pack & {
  // gdpr, dora, nis2, or custom.<tenant> for a client overlay.
  name: type_adel_pack_name | `custom.${string}`
  signature: 'verified' | 'unsigned_dev'
  // Set when the selected file was rejected and this is the previous good copy.
  kept?: { code: string }
}

type adel_pack_options = {
  dir?: string
  // PEM (SPKI) or base64 DER. A PEM written on one line with \n escapes is accepted.
  public_key?: string
  env?: string
  // Where the last verified copy of each pack is kept. Unset: no copy, no fallback.
  good_dir?: string
}

export function adel_packs_dir() {
  return process.env.ADEL_PACKS_DIR?.trim() || join(import.meta.dir, '..', 'packs')
}

function adel_public_key(raw: string): KeyObject {
  const text = raw.trim().replace(/\\n/g, '\n')
  if (text.startsWith('-----BEGIN')) return createPublicKey(text)
  return createPublicKey({ key: Buffer.from(text, 'base64'), format: 'der', type: 'spki' })
}

// openssl pkeyutl -sign writes the 64 raw bytes; a base64 signature is 88 characters.
function adel_signature(raw: Buffer) {
  return raw.length === 64 ? raw : Buffer.from(raw.toString('utf8').trim(), 'base64')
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

export function adel_pack_good_dir(options: adel_pack_options = {}) {
  return (options.good_dir ?? process.env.ADEL_PACK_GOOD_DIR)?.trim() || null
}

type adel_pack_read = { pack: adel_pack_loaded; body: Buffer; signed: Buffer | null }

async function adel_pack_read(
  file: string,
  pack_name: adel_pack_loaded['name'],
  pack_id: string,
  options: adel_pack_options,
): Promise<adel_pack_read> {
  const body = await adel_read(file)
  if (!body) throw lib_error.adel_pack_missing

  const key_text = options.public_key ?? process.env.ADEL_PACK_PUBLIC_KEY
  let signature: adel_pack_loaded['signature']
  let signed: Buffer | null = null
  if (key_text?.trim()) {
    signed = await adel_read(`${file}.sig`)
    let valid = false
    try {
      valid = Boolean(signed) && verify(null, body, adel_public_key(key_text), adel_signature(signed!))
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
  return { pack: { ...pack.data, name: pack_name, signature }, body, signed }
}

// Copies a verified pack and its signature to the good folder; the same bytes are not written
// again. A failure is logged: it never stops the pack that just verified.
async function adel_pack_keep(pack_name: string, read: adel_pack_read, good_dir: string) {
  if (read.pack.signature !== 'verified' || !read.signed) return
  const file = join(good_dir, `${pack_name}.json`)
  try {
    const [body, signed] = await Promise.all([adel_read(file), adel_read(`${file}.sig`)])
    if (body?.equals(read.body) && signed?.equals(read.signed)) return
    await mkdir(good_dir, { recursive: true })
    await writeFile(`${file}.sig.tmp`, read.signed)
    await writeFile(`${file}.tmp`, read.body)
    await rename(`${file}.sig.tmp`, `${file}.sig`)
    await rename(`${file}.tmp`, file)
  } catch (error) {
    console.warn('Adel could not keep a copy of the pack', pack_name, (error as { code?: string })?.code ?? 'error')
  }
}

// Errors of the file itself: the previous good copy may stand in. A pack name that is unknown or
// not available is a choice, not a bad file, and has no fallback.
const adel_pack_fallback: readonly lib_error_value[] = [
  lib_error.adel_pack_signature_invalid,
  lib_error.adel_pack_missing,
  lib_error.adel_pack_invalid,
]

async function adel_pack_file(pack_name: adel_pack_loaded['name'], pack_id: string, options: adel_pack_options): Promise<adel_pack_loaded> {
  const good_dir = adel_pack_good_dir(options)
  try {
    const read = await adel_pack_read(join(options.dir ?? adel_packs_dir(), `${pack_name}.json`), pack_name, pack_id, options)
    if (good_dir) await adel_pack_keep(pack_name, read, good_dir)
    return read.pack
  } catch (error) {
    if (!good_dir || !adel_pack_fallback.includes(error as lib_error_value)) throw error
    let previous: adel_pack_read
    try {
      // Verified again, with the key: a copy without a valid signature is never used.
      previous = await adel_pack_read(join(good_dir, `${pack_name}.json`), pack_name, pack_id, { ...options, env: 'no-unsigned' })
    } catch {
      throw error
    }
    const code = (error as lib_error_value).code
    console.warn(`Adel: ${pack_id} rejected (${code}); keeping the previous good version ${previous.pack.pack_version}`)
    return { ...previous.pack, kept: { code } }
  }
}

// The pack this install selected (book §7.2, §12: one meeting, one pack; the pilot loads
// pack.gdpr). ADEL_PACKS names it (gdpr by default); naming several is refused, so a swap to
// DORA or NIS2 is an env change and a restart, not a rebuild. ADEL_PACK_OVERLAY names the
// approved client overlay, if any. Clause ids must be unique across the pack and the overlay,
// so a flag's clause_id names one clause only.
export async function adel_pack_selection(
  options: adel_pack_options & { packs?: string; overlay?: string } = {},
): Promise<adel_pack_loaded[]> {
  const names = (options.packs ?? process.env.ADEL_PACKS ?? 'gdpr')
    .split(',')
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean)
  const unique = [...new Set(names)]
  if (unique.length !== 1) throw lib_error.adel_pack_one_only
  const loaded = [await adel_pack_load(unique[0]!, options)]
  const overlay = (options.overlay ?? process.env.ADEL_PACK_OVERLAY ?? '').trim().toLowerCase()
  if (overlay) loaded.push(await adel_overlay_load(overlay, options))
  const clause_ids = loaded.flatMap((pack) => pack.clauses.map((clause) => clause.clause_id))
  if (new Set(clause_ids).size !== clause_ids.length) throw lib_error.adel_pack_invalid
  return loaded
}

// A clause with the pack it comes from: a flag cites the pack id and version of its clause.
export type adel_clause_ref = type_adel_clause & { pack_id: string; pack_version: string }

// The clauses of the loaded packs that one of these detectors points at (what
// policy_list_clauses returns), in pack order: a clause that names the built-in detector, or
// the clause whose own words hit (term.<clause_id>).
export function adel_pack_clauses(packs: readonly type_adel_pack[], detector_ids: readonly string[]): adel_clause_ref[] {
  return packs.flatMap((pack) =>
    pack.clauses
      .filter(
        (clause) => detector_ids.includes(adel_term_detector(clause.clause_id)) || clause.detectors.some((detector) => detector_ids.includes(detector)),
      )
      .map((clause) => ({ ...clause, pack_id: pack.pack_id, pack_version: pack.pack_version })),
  )
}
