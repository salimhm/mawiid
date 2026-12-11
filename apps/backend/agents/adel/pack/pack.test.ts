import { afterAll, describe, expect, test } from 'bun:test'
import { generateKeyPairSync, sign } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { lib_error } from '@lib/error.lib'
import { adel_overlay_load, adel_pack_clauses, adel_pack_load, adel_pack_selection, adel_packs_dir } from '@agents/adel/pack/pack.ai'

const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const public_pem = publicKey.export({ type: 'spki', format: 'pem' }).toString()
const public_der = publicKey.export({ type: 'spki', format: 'der' }).toString('base64')

const folders: string[] = []
afterAll(async () => {
  await Promise.all(folders.map((folder) => rm(folder, { recursive: true, force: true })))
})

// A pack folder with gdpr.json signed by the test key (or with the given body and signature).
async function pack_folder(body?: string, signature?: string) {
  const folder = await mkdtemp(join(tmpdir(), 'adel-pack-'))
  folders.push(folder)
  const content = body ?? (await readFile(join(adel_packs_dir(), 'gdpr.json'), 'utf8'))
  await writeFile(join(folder, 'gdpr.json'), content)
  await writeFile(join(folder, 'gdpr.json.sig'), signature ?? sign(null, Buffer.from(content), privateKey).toString('base64'))
  return folder
}

async function thrown(work: () => Promise<unknown>) {
  try {
    await work()
  } catch (error) {
    return error
  }
  return null
}

describe('adel_pack_load', () => {
  test('a signed pack loads and is marked verified (PEM or base64 key)', async () => {
    const dir = await pack_folder()
    const pack = await adel_pack_load('gdpr', { dir, public_key: public_pem, env: 'production' })
    expect(pack).toMatchObject({ name: 'gdpr', pack_id: 'pack.gdpr', signature: 'verified' })
    expect(pack.clauses.length).toBeGreaterThan(0)
    expect((await adel_pack_load('gdpr', { dir, public_key: public_der, env: 'production' })).signature).toBe('verified')
    // A PEM written on one line in an env file.
    expect((await adel_pack_load('gdpr', { dir, public_key: public_pem.replace(/\n/g, '\\n'), env: 'production' })).signature).toBe('verified')
  })

  test('a changed pack or a wrong signature is a hard stop', async () => {
    const original = await readFile(join(adel_packs_dir(), 'gdpr.json'), 'utf8')
    const signature = sign(null, Buffer.from(original), privateKey).toString('base64')
    const changed = await pack_folder(original.replace('"high"', '"info"'), signature)
    expect(await thrown(() => adel_pack_load('gdpr', { dir: changed, public_key: public_pem }))).toBe(lib_error.adel_pack_signature_invalid)
    const garbage = await pack_folder(original, 'not a signature')
    expect(await thrown(() => adel_pack_load('gdpr', { dir: garbage, public_key: public_pem }))).toBe(lib_error.adel_pack_signature_invalid)
    const other_key = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' }).toString()
    const signed = await pack_folder()
    expect(await thrown(() => adel_pack_load('gdpr', { dir: signed, public_key: other_key }))).toBe(lib_error.adel_pack_signature_invalid)
  })

  test('without a public key, packs load unsigned in dev only', async () => {
    const pack = await adel_pack_load('gdpr', { public_key: '', env: 'dev' })
    expect(pack.signature).toBe('unsigned_dev')
    expect(await thrown(() => adel_pack_load('gdpr', { public_key: '', env: 'production' }))).toBe(lib_error.adel_pack_signature_invalid)
  })

  test('unknown packs, hooks and missing files are refused', async () => {
    expect(await thrown(() => adel_pack_load('../gdpr', { env: 'dev', public_key: '' }))).toBe(lib_error.adel_pack_unknown)
    expect(await thrown(() => adel_pack_load('hipaa', { env: 'dev', public_key: '' }))).toBe(lib_error.adel_pack_not_available)
    expect(await thrown(() => adel_pack_load('hds', { env: 'dev', public_key: '' }))).toBe(lib_error.adel_pack_not_available)
    const only_gdpr = await pack_folder()
    expect(await thrown(() => adel_pack_load('dora', { dir: only_gdpr, env: 'dev', public_key: '' }))).toBe(lib_error.adel_pack_missing)
  })

  test('a malformed pack, or a file holding another pack, is refused', async () => {
    const original = JSON.parse(await readFile(join(adel_packs_dir(), 'gdpr.json'), 'utf8'))
    const load = async (body: string) => thrown(() => pack_folder(body).then((dir) => adel_pack_load('gdpr', { dir, public_key: public_pem })))
    expect(await load('{ not json')).toBe(lib_error.adel_pack_invalid)
    expect(await load(JSON.stringify({ ...original, pack_id: 'pack.dora' }))).toBe(lib_error.adel_pack_invalid)
    expect(await load(JSON.stringify({ ...original, clauses: [...original.clauses, original.clauses[0]] }))).toBe(lib_error.adel_pack_invalid)
    const unknown_detector = { ...original.clauses[0], clause_id: 'gdpr.x', detectors: ['mind_reading'] }
    expect(await load(JSON.stringify({ ...original, clauses: [unknown_detector] }))).toBe(lib_error.adel_pack_invalid)
  })
})

describe('adel_pack_selection', () => {
  test('the shipped draft packs load together, with clause ids unique across them', async () => {
    const packs = await adel_pack_selection({ packs: 'gdpr, dora,nis2', overlay: '', env: 'dev', public_key: '' })
    expect(packs.map((pack) => pack.pack_id)).toEqual(['pack.gdpr', 'pack.dora', 'pack.nis2'])
    for (const pack of packs) expect(pack.pack_version).toEndWith('-draft')
  })

  test('gdpr alone by default, and an unknown or hook pack stops the selection', async () => {
    const saved = process.env.ADEL_PACKS
    delete process.env.ADEL_PACKS
    try {
      expect((await adel_pack_selection({ overlay: '', env: 'dev', public_key: '' })).map((pack) => pack.name)).toEqual(['gdpr'])
    } finally {
      if (saved !== undefined) process.env.ADEL_PACKS = saved
    }
    expect(await thrown(() => adel_pack_selection({ packs: 'gdpr,hipaa', overlay: '', env: 'dev', public_key: '' }))).toBe(lib_error.adel_pack_not_available)
    expect(await thrown(() => adel_pack_selection({ packs: 'gdpr,sox', overlay: '', env: 'dev', public_key: '' }))).toBe(lib_error.adel_pack_unknown)
  })

  test('a signed client overlay loads next to the templates; a clause id clash stops the selection', async () => {
    const dir = await pack_folder()
    const overlay = (clause_id: string) =>
      JSON.stringify({
        pack_id: 'pack.custom.acme',
        pack_version: '1',
        forbids_sentiment: true,
        clauses: [{ clause_id, title: 'Acme: no client names', detectors: ['email'], severity: 'watch' }],
      })
    const write = async (body: string) => {
      await writeFile(join(dir, 'custom.acme.json'), body)
      await writeFile(join(dir, 'custom.acme.json.sig'), sign(null, Buffer.from(body), privateKey).toString('base64'))
    }
    await write(overlay('acme.client_names'))
    const packs = await adel_pack_selection({ dir, packs: 'gdpr', overlay: 'acme', public_key: public_pem })
    expect(packs.map((pack) => [pack.pack_id, pack.signature])).toEqual([
      ['pack.gdpr', 'verified'],
      ['pack.custom.acme', 'verified'],
    ])
    await write(overlay('gdpr.art9.health'))
    expect(await thrown(() => adel_pack_selection({ dir, packs: 'gdpr', overlay: 'acme', public_key: public_pem }))).toBe(lib_error.adel_pack_invalid)
    expect(await thrown(() => adel_overlay_load('../acme', { dir, public_key: public_pem }))).toBe(lib_error.adel_pack_unknown)
  })
})

describe('adel_pack_clauses', () => {
  test('returns the clauses that name one of the detectors', async () => {
    const pack = await adel_pack_load('gdpr', { env: 'dev', public_key: '' })
    expect(adel_pack_clauses([pack], ['card'])).toMatchObject([{ clause_id: 'gdpr.art32.security', pack_id: 'pack.gdpr', pack_version: pack.pack_version }])
    expect(adel_pack_clauses([pack], ['email', 'health_terms_ar']).map((clause) => clause.clause_id).sort()).toEqual([
      'gdpr.art5.minimisation',
      'gdpr.art9.health',
    ])
  })
})
