import { describe, expect, it } from 'vitest'
import { parseResponse } from '../../../src/shared/vault/protocol'
import { serializeCsv } from '../vault/csv-format'
import { LASTPASS_HEADER } from '../vault/csv'
import { importCsv } from './stub-vault-import'
import { parseVaultData } from './stub-vault-data'
import type { StubEntry } from './stub-vault-data'

const header = LASTPASS_HEADER.join(',')

async function runImport(text: string, entries: readonly StubEntry[] = [], fail = false) {
  let stored = entries
  let writes = 0
  let ids = 0
  const response = await importCsv(
    { id: 'i', type: 'importCsv', text },
    {
      entries,
      newId: () => `id-${++ids}`,
      now: () => 1,
      write: async (next) => {
        writes++
        if (fail) {
          throw new Error('synthetic storage failure')
        }
        stored = next
      }
    }
  )
  expect(parseResponse(response)).toEqual(response)
  return { response, stored, writes }
}

describe('stub vault import storage', () => {
  it('imports a folder, TOTP and several URLs with Desktop notes and one login URL', async () => {
    const { response, stored } = await runImport(
      `${header}\n"https://a.test/login\nhttps://b.test; https://c.test",u,p,SECRET,Original,A,Work,0`
    )
    expect(response).toEqual({ id: 'i', type: 'imported', saved: 1, skipped: 0, failed: 0 })
    expect(stored[0]?.item).toEqual({
      kind: 'login',
      title: 'A',
      folder: 'Work',
      username: 'u',
      password: 'p',
      urls: ['https://a.test/login'],
      notes:
        'Original\n\n[LastPass import]\nTOTP secret: SECRET\nOther URLs:\nhttps://b.test\nhttps://c.test'
    })
    expect(parseVaultData({ version: 1, locked: false, entries: stored }).entries).toEqual(stored)
  })

  it('preserves favorites, unknown columns and secure note credentials in notes', async () => {
    const { response, stored } = await runImport(
      `${header},custom\nhttp://sn,u,p,SECRET,body,Note,Work,1,keep`
    )
    expect(response).toMatchObject({ saved: 1, skipped: 0, failed: 0 })
    expect(stored[0]?.item).toEqual({
      kind: 'note',
      title: 'Note',
      folder: 'Work',
      body: 'body\n\n[LastPass import]\nFavorite: yes\ncustom: keep\nUsername: u\nPassword: p\nTOTP secret: SECRET'
    })
  })

  it.each([
    [
      'card',
      'NoteType:Credit Card\nNumber:4111111111111111\nSecurity Code:123\nExpiration Date:January,2030\nCustom:keep\nNotes:original'
    ],
    ['identity', 'NoteType:Address\nFirst Name:Demo\nCustom:keep\nNotes:original']
  ])('imports %s fields as login notes without losing raw fields', async (kind, raw) => {
    const { response, stored } = await runImport(
      serializeCsv([[...LASTPASS_HEADER], ['http://sn', '', '', '', raw, 'Synthetic', 'Work', '1']])
    )
    expect(response).toEqual({ id: 'i', type: 'imported', saved: 1, skipped: 0, failed: 0 })
    expect(stored[0]?.item).toEqual({
      kind: 'login',
      title: 'Synthetic',
      folder: 'Work',
      username: '',
      password: '',
      urls: [],
      notes: `[LastPass import]\nFavorite: yes\nImported ${kind}:\n${raw}`
    })
  })

  it('skips duplicates in storage and the file, and missing credentials', async () => {
    const existing: StubEntry = {
      uuid: 'existing',
      updatedAt: 0,
      item: { kind: 'login', title: 'A', username: 'u', password: 'p', urls: ['https://a.test'] }
    }
    const { response, stored } = await runImport(
      `${header}\nhttps://A.test:443/path,u,p,SECRET,extra,A,Work,1\nhttps://b.test/path,u,p,,,B,,0\nhttps://b.test/other,u,p,,,B,,0\nhttps://c.test,,,,,C,,0`,
      [existing]
    )
    expect(response).toEqual({
      id: 'i',
      type: 'imported',
      saved: 1,
      skipped: 3,
      failed: 0,
      skippedRows: [
        { row: 2, reason: 'duplicate' },
        { row: 4, reason: 'duplicate' },
        { row: 5, reason: 'missing_credentials' }
      ],
      skipReasons: { duplicate: 2, missing_credentials: 1 }
    })
    expect(stored).toHaveLength(2)
  })

  it('keeps different note bodies and different credential tuples', async () => {
    const rows = [
      'http://sn,,,,one,Note,,0',
      'http://sn,,,,two,Note,,0',
      'http://sn,,,,one,Note,Work,0',
      ...['https://a.test', 'http://a.test', 'https://a.test:444', 'https://sub.a.test'].map(
        (url) => `${url},u,p,,,A,,0`
      ),
      'https://a.test,other,p,,,A,,0',
      'https://a.test,u,other,,,A,,0',
      'https://a.test,u,p,,,Other,,0'
    ]
    const { response } = await runImport([header, ...rows].join('\n'))
    expect(response).toMatchObject({ saved: 9, skipped: 1, skipReasons: { duplicate: 1 } })
  })

  it('excludes existing structured items from the Desktop duplicate check', async () => {
    const existing: StubEntry = {
      uuid: 'card',
      updatedAt: 0,
      item: {
        kind: 'card',
        title: 'Synthetic',
        cardholder: 'Demo',
        number: '4111111111111111',
        expMonth: 1,
        expYear: 2030,
        cvv: '123'
      }
    }
    const raw = 'NoteType:Address\nFirst Name:Demo'
    const { response } = await runImport(
      serializeCsv([[...LASTPASS_HEADER], ['http://sn', '', '', '', raw, 'Synthetic', '', '0']]),
      [existing]
    )
    expect(response).toEqual({ id: 'i', type: 'imported', saved: 1, skipped: 0, failed: 0 })
  })

  it('reports invalid_item only for a row that fails validation', async () => {
    const urls = Array.from({ length: 10001 }, () => 'https://a.test').join('\n')
    const { response } = await runImport(`${header}\n"${urls}",u,p,,,A,,0`)
    expect(response).toMatchObject({ saved: 0, skipped: 1, skipReasons: { invalid_item: 1 } })
  })

  it('counts a failed batch as failures and leaves storage unchanged', async () => {
    const { response, stored, writes } = await runImport(
      `${header}\nhttps://a.test,u,p,,,A,,0\nhttps://b.test,u,p,,,B,,0\nhttps://a.test/other,u,p,,,A,,0`,
      [],
      true
    )
    expect(response).toEqual({
      id: 'i',
      type: 'imported',
      saved: 0,
      skipped: 1,
      failed: 2,
      skippedRows: [{ row: 4, reason: 'duplicate' }],
      skipReasons: { duplicate: 1 }
    })
    expect(stored).toEqual([])
    expect(writes).toBe(1)
  })
})
