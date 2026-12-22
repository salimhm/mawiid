import { expect, test } from 'bun:test'
import { RedisClient } from 'bun'
import { jwt } from '@elysiajs/jwt'
import { ai_audit_append } from '@ai/audit.ai'
import { create_database_client, postgres_vault_location } from '@db/client.db'
import { lib_error } from '@lib/error.lib'
import { service_vault } from '@module/main/vault/vault.service'
import { service_room } from '@module/tenant/room/room.service'

const database_url = process.env.MAWIID_TEST_POSTGRES_URL

test.skipIf(!database_url)('Postgres shares one pilot database and serializes audit writes across rooms', async () => {
  const previous_url = process.env.DATABASE_URL
  const previous_tenant = process.env.INSTALL_TENANT_ID
  process.env.DATABASE_URL = database_url
  process.env.INSTALL_TENANT_ID = 'lds-pilot-1'
  const database = create_database_client()
  try {
    const vault = database.vault_db(postgres_vault_location)
    const user_username = `pilot-${crypto.randomUUID()}`
    const user_password = crypto.randomUUID()
    const first = await database.main_db.user.create({
      data: {
        user_first_name: 'Pilot',
        user_last_name: 'One',
        user_username,
        user_password_hash: await Bun.password.hash(user_password),
        user_email_verified_at: new Date(),
      },
    })
    const second = await database.main_db.user.create({ data: { user_first_name: 'Pilot', user_last_name: 'Two' } })
    if (process.env.MAWIID_TEST_REDIS_URL) {
      const redis = new RedisClient(process.env.MAWIID_TEST_REDIS_URL)
      const previous_secret = process.env.JWT_SECRET_KEY
      process.env.JWT_SECRET_KEY ||= 'mawiid-test-jwt-secret'
      try {
        const { service_auth } = await import('@module/main/auth/auth.service')
        const { jwt: signer } = jwt({ secret: crypto.randomUUID() }).decorator
        const session = await service_auth.login({ user_identifier: user_username, user_password }, signer, database, redis)
        expect(session.body.data.user.user_id).toBe(first.user_id)
        expect(await signer.verify(session.body.data.access_token)).toMatchObject({ user_id: first.user_id })
      } finally {
        redis.close()
        if (previous_secret === undefined) delete process.env.JWT_SECRET_KEY
        else process.env.JWT_SECRET_KEY = previous_secret
      }
    }
    const first_vault = await service_vault.create(first.user_id, database)
    const second_vault = await service_vault.create(second.user_id, database)

    const { data: first_room } = await service_room.create({
      room_title: 'Pilot one', vault_id: first_vault.vault_id, user_ids: [second.user_id],
    }, first, database)
    const { data: second_room } = await service_room.create({
      room_title: 'Pilot two', vault_id: second_vault.vault_id,
    }, second, database)
    expect((await service_room.find({ vault_id: second_vault.vault_id }, second, database)).data.map((room) => room.room_uid)).toEqual([second_room.room_uid])
    await expect(service_room.join({ vault_id: second_vault.vault_id, room_uid: first_room.room_uid }, second, database)).rejects.toEqual(lib_error.room_not_found)
    await expect(service_room.join({ vault_id: first_vault.vault_id, room_uid: first_room.room_uid }, second, database)).resolves.toHaveProperty('data')

    const [initial] = await vault.$queryRaw<{ ok: boolean; rows: bigint }[]>`SELECT * FROM public.audit_verify_tenant()`
    const writes = await Promise.all(Array.from({ length: 16 }, (_, index) => {
      const room = index % 2 === 0 ? first_room : second_room
      return ai_audit_append(vault, {
        room_id: room.room_id, room_uid: room.room_uid, user_id: room.user_id, agent: 'anis', action: 'pilot.test',
      })
    }))
    expect(new Set(writes.map((row) => row.audit_prev_hash)).size).toBe(writes.length)
    const checked = await vault.$queryRaw<{ ok: boolean; rows: bigint }[]>`SELECT * FROM public.audit_verify_tenant()`
    const [created] = writes
    if (!initial || !created) throw new Error('Expected the pilot chain and audit rows')
    expect(checked[0]).toMatchObject({ ok: true, rows: initial.rows + 16n })
    await expect(Promise.resolve(vault.audit.update({ where: { audit_id: created.audit_id }, data: { audit_action: 'modified' } }))).rejects.toThrow('append-only')
    await expect(Promise.resolve(vault.audit.delete({ where: { audit_id: created.audit_id } }))).rejects.toThrow('append-only')
  } finally {
    await database.close()
    if (previous_url === undefined) delete process.env.DATABASE_URL
    else process.env.DATABASE_URL = previous_url
    if (previous_tenant === undefined) delete process.env.INSTALL_TENANT_ID
    else process.env.INSTALL_TENANT_ID = previous_tenant
  }
})
