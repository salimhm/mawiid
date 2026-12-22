import { describe, expect, test } from 'bun:test'
import { CAPTION_LANGUAGES, initials, profileChanges } from './profile'

const user = { user_first_name: 'Sara', user_last_name: 'Alaoui', user_language: 'fr' }

describe('profileChanges', () => {
  test('nothing changed sends nothing', () => {
    expect(profileChanges(user, { first: 'Sara', last: 'Alaoui', language: 'fr' })).toEqual({})
  })

  test('spaces around a name are not a change', () => {
    expect(profileChanges(user, { first: ' Sara ', last: 'Alaoui', language: 'fr' })).toEqual({})
  })

  test('sends only the fields that changed, trimmed', () => {
    expect(profileChanges(user, { first: 'Sarah ', last: 'Alaoui', language: 'ar-MA' })).toEqual({
      user_first_name: 'Sarah',
      user_language: 'ar-MA',
    })
  })

  test('an account without a language counts as English', () => {
    const plain = { ...user, user_language: null }
    expect(profileChanges(plain, { first: 'Sara', last: 'Alaoui', language: 'en' })).toEqual({})
    expect(profileChanges(plain, { first: 'Sara', last: 'Alaoui', language: 'fr' })).toEqual({ user_language: 'fr' })
  })
})

test('the caption languages match the backend list', () => {
  expect(CAPTION_LANGUAGES.map((language) => language.code)).toEqual(['en', 'fr', 'ar', 'ar-MA'])
})

test('initials', () => {
  expect(initials(user)).toBe('SA')
  expect(initials({ user_first_name: ' ', user_last_name: '' })).toBe('?')
})
