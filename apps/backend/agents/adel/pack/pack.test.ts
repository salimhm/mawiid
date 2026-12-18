import { afterAll, describe, expect, test } from 'bun:test'
import { generateKeyPairSync, sign } from 'node:crypto'
import { mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises'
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

  test('the raw signature openssl writes is read too (book §12: openssl pkeyutl -sign -rawin)', async () => {
    const original = await readFile(join(adel_packs_dir(), 'gdpr.json'))
    const folder = await pack_folder(original.toString('utf8'))
    await writeFile(join(folder, 'gdpr.json.sig'), sign(null, original, privateKey))
    expect((await adel_pack_load('gdpr', { dir: folder, public_key: public_pem, env: 'production' })).signature).toBe('verified')
  })

  test('one flipped byte of a signed pack is refused (Friday check 5)', async () => {
    const original = await readFile(join(adel_packs_dir(), 'gdpr.json'))
    const flipped = Buffer.from(original)
    flipped[10] = flipped[10]! ^ 1
    const folder = await pack_folder(flipped.toString('latin1'))
    await writeFile(join(folder, 'gdpr.json'), flipped)
    await writeFile(join(folder, 'gdpr.json.sig'), sign(null, original, privateKey))
    expect(await thrown(() => adel_pack_load('gdpr', { dir: folder, public_key: public_pem }))).toBe(lib_error.adel_pack_signature_invalid)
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
    const base = original.clauses[0]
    const unknown_detector = { ...base, clause_id: 'gdpr.x', detectors: ['mind_reading'] }
    expect(await load(JSON.stringify({ ...original, clauses: [unknown_detector] }))).toBe(lib_error.adel_pack_invalid)
    // A clause needs words or detectors, a host_line, and must stay off the participants' screens.
    expect(await load(JSON.stringify({ ...original, clauses: [{ ...base, terms: [] }] }))).toBe(lib_error.adel_pack_invalid)
    expect(await load(JSON.stringify({ ...original, clauses: [{ ...base, host_line: undefined }] }))).toBe(lib_error.adel_pack_invalid)
    expect(await load(JSON.stringify({ ...original, clauses: [{ ...base, participant_visible: true }] }))).toBe(lib_error.adel_pack_invalid)
  })
})

describe('adel_pack_selection', () => {
  test('the book §12 pilot packs: each loads alone, at 1.0.0-pilot', async () => {
    const loaded = []
    for (const name of ['gdpr', 'dora', 'nis2']) loaded.push(...(await adel_pack_selection({ packs: name, overlay: '', env: 'dev', public_key: '' })))
    expect(loaded.map((pack) => [pack.pack_id, pack.pack_version, pack.forbids_sentiment, pack.clauses.map((clause) => clause.clause_id)])).toEqual([
      ['pack.gdpr', '1.0.0-pilot', true, ['gdpr.identifier.1', 'gdpr.secret.1']],
      ['pack.dora', '1.0.0-pilot', false, ['dora.ict.1']],
      ['pack.nis2', '1.0.0-pilot', false, ['nis2.incident.1']],
    ])
    for (const clause of loaded.flatMap((pack) => pack.clauses)) expect(clause).toMatchObject({ participant_visible: false, detectors: [] })
  })

  test('one meeting, one pack: naming several is refused', async () => {
    expect(await thrown(() => adel_pack_selection({ packs: 'gdpr,dora', overlay: '', env: 'dev', public_key: '' }))).toBe(lib_error.adel_pack_one_only)
    expect(await thrown(() => adel_pack_selection({ packs: ' , ', overlay: '', env: 'dev', public_key: '' }))).toBe(lib_error.adel_pack_one_only)
    // The same name twice is still one pack.
    expect((await adel_pack_selection({ packs: 'dora, DORA', overlay: '', env: 'dev', public_key: '' })).map((pack) => pack.name)).toEqual(['dora'])
  })

  test('gdpr alone by default, and an unknown or hook pack stops the selection', async () => {
    const saved = process.env.ADEL_PACKS
    delete process.env.ADEL_PACKS
    try {
      expect((await adel_pack_selection({ overlay: '', env: 'dev', public_key: '' })).map((pack) => pack.name)).toEqual(['gdpr'])
    } finally {
      if (saved !== undefined) process.env.ADEL_PACKS = saved
    }
    expect(await thrown(() => adel_pack_selection({ packs: 'hipaa', overlay: '', env: 'dev', public_key: '' }))).toBe(lib_error.adel_pack_not_available)
    expect(await thrown(() => adel_pack_selection({ packs: 'sox', overlay: '', env: 'dev', public_key: '' }))).toBe(lib_error.adel_pack_unknown)
  })

  test('a signed client overlay loads next to the templates; a clause id clash stops the selection', async () => {
    const dir = await pack_folder()
    const overlay = (clause_id: string) =>
      JSON.stringify({
        pack_id: 'pack.custom.acme',
        pack_version: '1',
        forbids_sentiment: true,
        clauses: [{ clause_id, terms: ['project falcon'], severity: 'watch', host_line: 'This pack flags an Acme code name.', participant_visible: false }],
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
    await write(overlay('gdpr.secret.1'))
    expect(await thrown(() => adel_pack_selection({ dir, packs: 'gdpr', overlay: 'acme', public_key: public_pem }))).toBe(lib_error.adel_pack_invalid)
    expect(await thrown(() => adel_overlay_load('../acme', { dir, public_key: public_pem }))).toBe(lib_error.adel_pack_unknown)
  })
})

describe('adel_pack_clauses', () => {
  test("a term hit points at its own clause; a built-in detector at the clauses that name it", async () => {
    const pack = await adel_pack_load('gdpr', { env: 'dev', public_key: '' })
    expect(adel_pack_clauses([pack], ['term.gdpr.secret.1'])).toMatchObject([{ clause_id: 'gdpr.secret.1', pack_id: 'pack.gdpr', pack_version: '1.0.0-pilot' }])
    // The pilot packs name no built-in detector.
    expect(adel_pack_clauses([pack], ['card', 'secret', 'term.dora.ict.1'])).toEqual([])
    const named = { ...pack, clauses: [{ ...pack.clauses[0]!, detectors: ['ma_cin' as const] }] }
    expect(adel_pack_clauses([named], ['ma_cin']).map((clause) => clause.clause_id)).toEqual(['gdpr.identifier.1'])
  })
})

describe('the previous good pack (book §7.2)', () => {
  async function good_folder() {
    const folder = await mkdtemp(join(tmpdir(), 'adel-good-'))
    folders.push(folder)
    return folder
  }
  const version = (body: string, to: string) => body.replace('"pack_version": "1.0.0-pilot"', `"pack_version": "${to}"`)

  test('a verified pack is copied; a new file with a bad signature keeps that copy, marked kept', async () => {
    const original = await readFile(join(adel_packs_dir(), 'gdpr.json'), 'utf8')
    expect(original).toContain('"pack_version": "1.0.0-pilot"')
    const good_dir = await good_folder()
    const dir = await pack_folder(original)
    const first = await adel_pack_load('gdpr', { dir, good_dir, public_key: public_pem, env: 'production' })
    expect(first.kept).toBeUndefined()
    expect(await readFile(join(good_dir, 'gdpr.json'), 'utf8')).toBe(original)

    // The release ships 1.0.1 with a signature that does not match it.
    await writeFile(join(dir, 'gdpr.json'), version(original, '1.0.1-pilot'))
    const kept = await adel_pack_load('gdpr', { dir, good_dir, public_key: public_pem, env: 'production' })
    expect(kept).toMatchObject({ pack_id: 'pack.gdpr', pack_version: '1.0.0-pilot', signature: 'verified', kept: { code: 'adel-pack-signature-invalid' } })
    // The good copy is not overwritten by the rejected file.
    expect(await readFile(join(good_dir, 'gdpr.json'), 'utf8')).toBe(original)
  })

  test('a newer verified pack replaces the copy', async () => {
    const original = await readFile(join(adel_packs_dir(), 'gdpr.json'), 'utf8')
    const good_dir = await good_folder()
    await adel_pack_load('gdpr', { dir: await pack_folder(original), good_dir, public_key: public_pem, env: 'production' })
    const newer = version(original, '1.0.1-pilot')
    const pack = await adel_pack_load('gdpr', { dir: await pack_folder(newer), good_dir, public_key: public_pem, env: 'production' })
    expect(pack.pack_version).toBe('1.0.1-pilot')
    expect(await readFile(join(good_dir, 'gdpr.json'), 'utf8')).toBe(newer)
  })

  test('a missing or invalid file also keeps the copy', async () => {
    const good_dir = await good_folder()
    const dir = await pack_folder()
    await adel_pack_load('gdpr', { dir, good_dir, public_key: public_pem, env: 'production' })
    const broken = '{"pack_id": "pack.gdpr"}'
    await writeFile(join(dir, 'gdpr.json'), broken)
    await writeFile(join(dir, 'gdpr.json.sig'), sign(null, Buffer.from(broken), privateKey))
    expect((await adel_pack_load('gdpr', { dir, good_dir, public_key: public_pem, env: 'production' })).kept).toEqual({ code: 'adel-pack-invalid' })
    await unlink(join(dir, 'gdpr.json'))
    expect((await adel_pack_load('gdpr', { dir, good_dir, public_key: public_pem, env: 'production' })).kept).toEqual({ code: 'adel-pack-missing' })
  })

  test('no good copy, a changed copy, or no good folder: the pack is not loaded', async () => {
    const original = await readFile(join(adel_packs_dir(), 'gdpr.json'), 'utf8')
    const bad = await pack_folder(original, 'not a signature')
    const empty = await good_folder()
    expect(await thrown(() => adel_pack_load('gdpr', { dir: bad, good_dir: empty, public_key: public_pem }))).toBe(lib_error.adel_pack_signature_invalid)
    expect(await thrown(() => adel_pack_load('gdpr', { dir: bad, public_key: public_pem, env: 'production' }))).toBe(lib_error.adel_pack_signature_invalid)
    // Someone edits the kept copy: it is verified again, so it is not used either.
    const good_dir = await good_folder()
    await adel_pack_load('gdpr', { dir: await pack_folder(original), good_dir, public_key: public_pem, env: 'production' })
    await writeFile(join(good_dir, 'gdpr.json'), original.replace('"high"', '"info"'))
    expect(await thrown(() => adel_pack_load('gdpr', { dir: bad, good_dir, public_key: public_pem }))).toBe(lib_error.adel_pack_signature_invalid)
  })

  test('an unsigned dev pack is never copied, and a copy is never used without the key', async () => {
    const good_dir = await good_folder()
    await adel_pack_load('gdpr', { good_dir, public_key: '', env: 'dev' })
    expect(await thrown(() => readFile(join(good_dir, 'gdpr.json')))).toMatchObject({ code: 'ENOENT' })
    await adel_pack_load('gdpr', { dir: await pack_folder(), good_dir, public_key: public_pem, env: 'production' })
    const missing = await good_folder()
    expect(await thrown(() => adel_pack_load('gdpr', { dir: missing, good_dir, public_key: '', env: 'dev' }))).toBe(lib_error.adel_pack_missing)
  })

  test('a pack name that is unknown or not available has no fallback', async () => {
    const good_dir = await good_folder()
    expect(await thrown(() => adel_pack_load('sox', { good_dir, public_key: public_pem }))).toBe(lib_error.adel_pack_unknown)
    expect(await thrown(() => adel_pack_load('hipaa', { good_dir, public_key: public_pem }))).toBe(lib_error.adel_pack_not_available)
  })
})
