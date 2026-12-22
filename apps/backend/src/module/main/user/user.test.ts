import { describe, expect, mock, test } from 'bun:test'
import { Elysia } from 'elysia'
import type { create_database_client } from '@db/client.db'
import { lib_error } from '@lib/error.lib'
import { dto_user } from '@module/main/user/user.dto'
import { service_user } from '@module/main/user/user.service'

const payload = { user_id: 12 }
const row = {
  user_id: 12,
  user_phone: null,
  user_username: 'sara',
  user_email: 'sara@example.com',
  user_email_verified_at: new Date('2026-12-01T10:00:00Z'),
  user_first_name: 'Sara',
  user_last_name: 'Alaoui',
  user_image: null,
  user_language: 'fr',
  created_at: new Date('2026-12-01T09:00:00Z'),
}

function fixture(user: unknown = row) {
  const findFirst = mock(async (_query: any) => user)
  const update = mock(async (query: any) => ({ ...row, ...query.data }))
  const database = { main_db: { user: { findFirst, update } } } as unknown as ReturnType<typeof create_database_client>
  return { database, findFirst, update }
}

const validator = new Elysia().patch('/', ({ body }) => body, { body: dto_user.update.body })
async function send(body: unknown) {
  return await validator.handle(new Request('http://localhost/', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }))
}
async function validate(body: unknown) {
  return (await send(body)).status
}

describe('dto_user.update', () => {
  test('accepts names and a caption language', async () => {
    expect(await validate({ user_first_name: 'Sara', user_last_name: 'Alaoui', user_language: 'ar-MA' })).toBe(200)
    expect(await validate({ user_language: 'en' })).toBe(200)
  })

  test.each([
    { user_first_name: '' },
    { user_first_name: '   ' },
    { user_last_name: 'x'.repeat(65) },
    { user_language: 'de' },
  ])('rejects %o', async (body) => {
    expect(await validate(body)).toBe(422)
  })

  test('a field that was not sent stays unset', async () => {
    expect(await (await send({ user_first_name: 'Sara' })).json()).toEqual({ user_first_name: 'Sara' })
    expect(await (await send({})).json()).toEqual({})
  })

  test('drops the sign-in fields, so they never reach the service', async () => {
    const response = await send({ user_language: 'en', user_email: 'other@example.com', user_username: 'other', user_password_hash: 'x', user_id: 1 })
    expect(await response.json()).toEqual({ user_language: 'en' })
  })
})

describe('service_user.me', () => {
  test('reads only the signed-in user, without the password hash or session version', async () => {
    const { database, findFirst } = fixture()
    const { data } = await service_user.me(payload, database)
    expect(data.user_first_name).toBe('Sara')
    const query = findFirst.mock.calls[0]![0]
    expect(query.where).toEqual({ user_id: 12, deleted_at: null })
    expect(query.select.user_password_hash).toBeUndefined()
    expect(query.select.user_session_version).toBeUndefined()
  })

  test('a deleted account is not found', async () => {
    const { database } = fixture(null)
    await expect(service_user.me(payload, database)).rejects.toBe(lib_error.user_not_found)
  })
})

describe('service_user.update', () => {
  test('trims names and changes only what was sent, on the signed-in user', async () => {
    const { database, update } = fixture()
    const { data } = await service_user.update({ user_first_name: '  Sarah ' }, payload, database)
    const query = update.mock.calls[0]![0]
    expect(query.where).toEqual({ user_id: 12 })
    expect(query.data).toEqual({ user_first_name: 'Sarah' })
    expect(query.select.user_password_hash).toBeUndefined()
    expect(data.user_first_name).toBe('Sarah')
  })

  test('saves the caption language', async () => {
    const { database, update } = fixture()
    await service_user.update({ user_language: 'ar-MA' }, payload, database)
    expect(update.mock.calls[0]![0].data).toEqual({ user_language: 'ar-MA' })
  })

  test('nothing to change is refused', async () => {
    const { database, update } = fixture()
    await expect(service_user.update({}, payload, database)).rejects.toBe(lib_error.validation_error)
    expect(update).not.toHaveBeenCalled()
  })

  test('a deleted account cannot be changed', async () => {
    const { database, update } = fixture(null)
    await expect(service_user.update({ user_language: 'en' }, payload, database)).rejects.toBe(lib_error.user_not_found)
    expect(update).not.toHaveBeenCalled()
  })
})
