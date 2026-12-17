import { describe, expect, it } from 'vitest'
import {
  EXPECTED_RESPONSE,
  PAIRING_CODE,
  isResponseFor,
  parseRequest,
  parseResponse,
  type VaultItem,
  type VaultRequest,
  type VaultRequestType,
  type VaultResponse
} from '../../../src/shared/vault/protocol'
import { cryptoRandom } from '../vault/random'
import { previewTotp } from '../vault/totp'
import { createMemoryStore } from './kv'
import type { KeyValueStore } from '../../../src/shared/desktop/link'
import {
  BAD_TOTP_SECRET,
  MALFORMED_REQUEST,
  STUB_VAULT_FAILURE,
  createStubVault
} from './stub-vault'
import { DEMO_TOTP_SECRET, STUB_VAULT_KEY } from './stub-vault-data'

const NOW = Date.UTC(2026, 9, 4, 12, 0, 0)
const DAY = 86_400_000
const CODE = 'able-about-above-acid-acorn-acre'

/** Every request type this suite sent, so the last test can prove all of them were covered. */
const exercised = new Set<VaultRequestType>()

function setup(opts: { paired?: boolean; store?: KeyValueStore } = {}) {
  const store = opts.store ?? createMemoryStore()
  const clock = { now: NOW }
  const pairing = { paired: opts.paired ?? true }
  let n = 0
  const vault = createStubVault({
    store,
    now: () => clock.now,
    newId: () => `uuid-${(n += 1)}`,
    rng: cryptoRandom,
    pairing: {
      isPaired: () => Promise.resolve(pairing.paired),
      pair: () => {
        pairing.paired = true
        return Promise.resolve(CODE)
      }
    }
  })
  let seq = 0
  /** Send a request: it must round-trip parseRequest, and the answer must pass parseResponse. */
  async function call(body: Record<string, unknown>): Promise<VaultResponse> {
    const req = { id: `r${(seq += 1)}`, ...body } as VaultRequest
    expect(parseRequest(req)).toEqual(req)
    exercised.add(req.type)
    const res = await vault(req)
    expect(res.id).toBe(req.id)
    expect(parseResponse(res)).toEqual(res)
    expect(isResponseFor(req.type, res)).toBe(true)
    return res
  }
  async function uuidOf(title: string): Promise<string> {
    const res = await call({ type: 'list', query: title })
    if (res.type !== 'items' || res.entries[0] === undefined) {
      throw new Error(`no entry ${title}`)
    }
    return res.entries[0].uuid
  }
  return { store, clock, pairing, vault, call, uuidOf }
}

const newLogin = (over: Partial<Extract<VaultItem, { kind: 'login' }>> = {}): VaultItem => ({
  kind: 'login',
  title: 'Gist (demo)',
  urls: ['https://gist.github.com'],
  username: 'demo@offgrid.test',
  password: 'correct-horse-battery-staple-9',
  ...over
})

describe('stub vault: pairing and lock state', () => {
  it('answers not_paired before pairing, and pairingCode pairs', async () => {
    const v = setup({ paired: false })
    for (const type of ['hello', 'status', 'lock', 'requestUnlock'] as const) {
      const body = type === 'hello' ? { type, version: 1, extensionId: 'ext' } : { type }
      expect(await v.call(body)).toMatchObject({ type: 'status', state: 'not_paired' })
    }
    expect(await v.call({ type: 'match', origin: 'https://github.com' })).toMatchObject({
      type: 'denied',
      reason: 'not_paired'
    })
    const pairing = await v.call({ type: 'pairingCode' })
    expect(pairing).toMatchObject({ type: 'pairing', code: CODE })
    expect(CODE).toMatch(PAIRING_CODE)
    expect(await v.call({ type: 'status' })).toMatchObject({ state: 'unlocked' })
  })

  it('locks, refuses data requests while locked, and unlocks on requestUnlock', async () => {
    const v = setup()
    expect(await v.call({ type: 'hello', version: 1, extensionId: 'ext' })).toMatchObject({
      state: 'unlocked'
    })
    expect(await v.call({ type: 'lock' })).toMatchObject({ type: 'status', state: 'locked' })
    expect(await v.call({ type: 'status' })).toMatchObject({ state: 'locked' })
    expect(await v.call({ type: 'list' })).toMatchObject({ type: 'denied', reason: 'locked' })
    expect(await v.call({ type: 'audit' })).toMatchObject({ type: 'denied', reason: 'locked' })
    // Lock state is persisted: a fresh instance on the same store is still locked.
    const again = setup({ store: v.store })
    expect(await again.call({ type: 'status' })).toMatchObject({ state: 'locked' })
    expect(await v.call({ type: 'requestUnlock' })).toMatchObject({ state: 'unlocked' })
    expect(await v.call({ type: 'list' })).toMatchObject({ type: 'items' })
  })
})

describe('stub vault: seed and lookups', () => {
  it('seeds synthetic demo entries on first run and persists them', async () => {
    const v = setup()
    const res = await v.call({ type: 'list' })
    if (res.type !== 'items') {
      throw new Error('expected items')
    }
    expect(res.entries).toHaveLength(8)
    expect(res.entries.every((e) => e.title.includes('(demo)'))).toBe(true)
    expect(await v.store.get(STUB_VAULT_KEY)).toMatchObject({ version: 1, locked: false })
    // A list row never carries a secret.
    expect(JSON.stringify(res)).not.toMatch(/password|4111111111111111|"123"/)
  })

  it('match returns only same-site logins, exact origin first, with no secrets', async () => {
    const v = setup()
    const gh = await v.call({ type: 'match', origin: 'https://github.com' })
    expect(gh).toMatchObject({
      type: 'matches',
      entries: [{ title: 'GitHub (demo)', username: 'demo@offgrid.test', kind: 'login' }]
    })
    expect(JSON.stringify(gh)).not.toContain('password')
    await v.call({ type: 'create', item: newLogin() })
    const gist = await v.call({ type: 'match', origin: 'https://gist.github.com' })
    if (gist.type !== 'matches') {
      throw new Error('expected matches')
    }
    expect(gist.entries.map((e) => e.title)).toEqual(['Gist (demo)', 'GitHub (demo)'])
    expect(await v.call({ type: 'match', origin: 'https://evil.example' })).toMatchObject({
      entries: []
    })
    // http on a non-loopback host is never fillable.
    expect(await v.call({ type: 'match', origin: 'http://github.com' })).toMatchObject({
      entries: []
    })
    expect(await v.call({ type: 'match', origin: 'http://127.0.0.1:7878' })).toMatchObject({
      entries: [{ title: 'Off Grid gateway (demo)' }]
    })
  })

  it('list filters by kind and query, sorted by title, with safe subtitles', async () => {
    const v = setup()
    const cards = await v.call({ type: 'list', kind: 'card' })
    expect(cards).toMatchObject({
      entries: [{ title: 'Test Visa (demo)', subtitle: '•••• 1111' }]
    })
    expect(await v.call({ type: 'list', kind: 'note' })).toMatchObject({
      entries: [{ subtitle: 'Secure note' }]
    })
    expect(await v.call({ type: 'list', kind: 'identity' })).toMatchObject({
      entries: [{ subtitle: 'sam@offgrid.test' }]
    })
    const q = await v.call({ type: 'list', query: '  EXAMPLE.test ' })
    if (q.type !== 'items') {
      throw new Error('expected items')
    }
    expect(q.entries.map((e) => e.title)).toEqual(['Demo forum (demo)', 'Demo shop (demo)'])
    expect(q.entries[0]).toMatchObject({ folder: 'Demo', favorite: false })
    expect(await v.call({ type: 'list', kind: 'login', query: 'nothing-matches' })).toMatchObject({
      entries: []
    })
  })

  it('get returns the full item, or not_found', async () => {
    const v = setup()
    const uuid = await v.uuidOf('Test Visa')
    expect(await v.call({ type: 'get', uuid })).toMatchObject({
      type: 'item',
      uuid,
      item: { kind: 'card', number: '4111111111111111' }
    })
    expect(await v.call({ type: 'get', uuid: 'missing' })).toMatchObject({
      type: 'denied',
      reason: 'not_found'
    })
  })
})

describe('stub vault: share', () => {
  it('share opens Share on the desktop and returns no secret, or not_found', async () => {
    const v = setup()
    const uuid = await v.uuidOf('Test Visa')
    const shown = await v.call({ type: 'share', uuid })
    expect(shown).toEqual({ id: expect.any(String), type: 'shareShown', uuid })
    expect(await v.call({ type: 'share', uuid: 'missing' })).toMatchObject({
      type: 'denied',
      reason: 'not_found'
    })
  })
})

describe('stub vault: reveal and one-time codes', () => {
  it('reveal re-checks the origin and includes the current TOTP', async () => {
    const v = setup()
    const uuid = await v.uuidOf('GitHub')
    const res = await v.call({ type: 'reveal', uuid, origin: 'https://github.com' })
    const expected = await previewTotp(DEMO_TOTP_SECRET, NOW)
    expect(res).toMatchObject({
      type: 'credential',
      username: 'demo@offgrid.test',
      totp: expected?.code
    })
    expect(await v.call({ type: 'reveal', uuid, origin: 'https://evil.example' })).toMatchObject({
      type: 'denied',
      reason: 'origin_mismatch'
    })
    expect(
      await v.call({ type: 'reveal', uuid: 'missing', origin: 'https://github.com' })
    ).toMatchObject({ reason: 'not_found' })
  })

  it('reveal of a login without TOTP omits it; a non-login is not_found', async () => {
    const v = setup()
    const forum = await v.uuidOf('Demo forum')
    const res = await v.call({ type: 'reveal', uuid: forum, origin: 'https://forum.example.test' })
    expect(res).toEqual({
      id: res.id,
      type: 'credential',
      username: 'demo@offgrid.test',
      password: 'password'
    })
    const note = await v.uuidOf('Cabin')
    expect(
      await v.call({ type: 'reveal', uuid: note, origin: 'https://github.com' })
    ).toMatchObject({
      reason: 'not_found'
    })
  })

  it('generateTotp answers a code and expiry, or the right denial', async () => {
    const v = setup()
    const gh = await v.uuidOf('GitHub')
    const expected = await previewTotp(DEMO_TOTP_SECRET, NOW)
    expect(
      await v.call({ type: 'generateTotp', uuid: gh, origin: 'https://github.com' })
    ).toMatchObject({
      type: 'totp',
      code: expected?.code,
      expiresAt: expected?.expiresAt
    })
    expect(
      await v.call({ type: 'generateTotp', uuid: gh, origin: 'https://other.example' })
    ).toMatchObject({ reason: 'origin_mismatch' })
    const forum = await v.uuidOf('Demo forum')
    expect(
      await v.call({ type: 'generateTotp', uuid: forum, origin: 'https://forum.example.test' })
    ).toMatchObject({ type: 'denied', reason: 'not_found' })
  })

  it('generateTotp with a corrupt stored secret is an error that leaks nothing', async () => {
    const v = setup()
    const saved = await v.call({ type: 'create', item: newLogin({ totpSecret: 'not base32 !!' }) })
    if (saved.type !== 'saved') {
      throw new Error('expected saved')
    }
    const req = { type: 'generateTotp', uuid: saved.uuid, origin: 'https://gist.github.com' }
    expect(await v.call(req)).toMatchObject({ type: 'error', message: BAD_TOTP_SECRET })
    // reveal still works, just without a code.
    const cred = await v.call({ ...req, type: 'reveal' })
    expect(cred).toMatchObject({ type: 'credential' })
    expect(cred).not.toHaveProperty('totp')
  })
})

describe('stub vault: writes', () => {
  it('create persists across instances', async () => {
    const v = setup()
    const saved = await v.call({ type: 'create', item: newLogin() })
    expect(saved).toMatchObject({ type: 'saved', uuid: 'uuid-9' })
    const again = setup({ store: v.store })
    expect(await again.call({ type: 'get', uuid: 'uuid-9' })).toMatchObject({
      item: { title: 'Gist (demo)' }
    })
  })

  it('update replaces the item and refreshes updatedAt; unknown is not_found', async () => {
    const v = setup()
    const uuid = await v.uuidOf('Demo forum')
    v.clock.now = NOW + 400 * DAY
    const res = await v.call({ type: 'update', uuid, item: newLogin({ title: 'Renamed (demo)' }) })
    expect(res).toMatchObject({ type: 'saved', uuid })
    expect(await v.call({ type: 'get', uuid })).toMatchObject({ item: { title: 'Renamed (demo)' } })
    const audit = await v.call({ type: 'audit' })
    // Only the updated login is fresh; the other three seeded logins are now over a year old.
    if (audit.type !== 'audit') {
      throw new Error('expected audit')
    }
    expect(audit.old).toHaveLength(3)
    expect(audit.old).not.toContain(uuid)
    expect(await v.call({ type: 'update', uuid: 'missing', item: newLogin() })).toMatchObject({
      reason: 'not_found'
    })
  })

  it('delete removes the entry; unknown is not_found', async () => {
    const v = setup()
    const uuid = await v.uuidOf('Cabin')
    expect(await v.call({ type: 'delete', uuid })).toMatchObject({ type: 'deleted' })
    expect(await v.call({ type: 'get', uuid })).toMatchObject({ reason: 'not_found' })
    expect(await v.call({ type: 'delete', uuid })).toMatchObject({ reason: 'not_found' })
  })

  it('saveLogin updates the same origin and username, else creates', async () => {
    const v = setup()
    const forum = await v.uuidOf('Demo forum')
    const origin = 'https://forum.example.test'
    const status = async (username: string, password: string) =>
      (await v.call({ type: 'loginStatus', origin, username, password })) as { status?: string }
    expect(await status('demo@offgrid.test', 'n3w-Pass-phrase!')).toMatchObject({
      status: 'changed'
    })
    expect(await status('nobody@offgrid.test', 'x')).toMatchObject({ status: 'new' })
    const same = await v.call({
      type: 'saveLogin',
      origin,
      username: 'demo@offgrid.test',
      password: 'n3w-Pass-phrase!'
    })
    expect(same).toMatchObject({ type: 'saved', uuid: forum })
    expect(await status('demo@offgrid.test', 'n3w-Pass-phrase!')).toMatchObject({
      status: 'saved'
    })
    expect(await v.call({ type: 'get', uuid: forum })).toMatchObject({
      item: { password: 'n3w-Pass-phrase!', title: 'Demo forum (demo)' }
    })
    const other = await v.call({
      type: 'saveLogin',
      origin,
      username: 'second@offgrid.test',
      password: 'x'
    })
    expect(other).toMatchObject({ type: 'saved', uuid: 'uuid-9' })
    expect(await v.call({ type: 'get', uuid: 'uuid-9' })).toMatchObject({
      item: {
        kind: 'login',
        title: 'forum.example.test',
        urls: [origin],
        username: 'second@offgrid.test'
      }
    })
    // A sibling subdomain is not the same origin: a new login, not an overwrite.
    const sub = await v.call({
      type: 'saveLogin',
      origin: 'https://www.forum.example.test',
      username: 'demo@offgrid.test',
      password: 'y'
    })
    expect(sub).toMatchObject({ uuid: 'uuid-10' })
  })

  it('serialises overlapping writes so none is lost', async () => {
    const v = setup()
    await Promise.all(
      [1, 2, 3].map((i) => v.call({ type: 'create', item: newLogin({ title: `T${i}` }) }))
    )
    const res = await v.call({ type: 'list', query: 'gist.github' })
    expect(res).toMatchObject({ entries: [{ title: 'T1' }, { title: 'T2' }, { title: 'T3' }] })
  })
})

describe('stub vault: audit', () => {
  it('reports the seeded weak, reused pair and scores the vault', async () => {
    const v = setup()
    const forum = await v.uuidOf('Demo forum')
    const shop = await v.uuidOf('Demo shop')
    expect(await v.call({ type: 'audit' })).toMatchObject({
      type: 'audit',
      weak: [forum, shop],
      reused: [[forum, shop]],
      old: [],
      score: 50
    })
    v.clock.now = NOW + 366 * DAY
    expect(await v.call({ type: 'audit' })).toMatchObject({ score: 0 })
  })
})

describe('stub vault: bad input and failures', () => {
  it('answers a malformed request with an error, never a throw', async () => {
    const v = setup()
    const bad = await v.vault({ id: 'x', type: 'nope' } as unknown as VaultRequest)
    expect(bad).toEqual({ id: 'x', type: 'error', message: MALFORMED_REQUEST })
    expect(parseResponse(bad)).toEqual(bad)
    const junk = await v.vault(null as unknown as VaultRequest)
    expect(junk).toMatchObject({ id: 'invalid', type: 'error' })
    expect(parseResponse(junk)).toEqual(junk)
    const noId = await v.vault({ id: '', type: 'status' } as VaultRequest)
    expect(noId.id).toBe('invalid')
  })

  it('a storage failure is a generic error', async () => {
    const store: KeyValueStore = {
      get: () => Promise.reject(new Error('disk on fire')),
      set: () => Promise.resolve()
    }
    const v = setup({ store })
    const res = await v.call({ type: 'list' })
    expect(res).toMatchObject({ type: 'error', message: STUB_VAULT_FAILURE })
    // The queue survives a failed task.
    expect(await v.call({ type: 'pairingCode' })).toMatchObject({ type: 'pairing' })
  })

  it('corrupt stored data is an empty vault and is not re-seeded', async () => {
    const store = createMemoryStore({ [STUB_VAULT_KEY]: { version: 1, entries: 'garbage' } })
    const v = setup({ store })
    expect(await v.call({ type: 'list' })).toMatchObject({ entries: [] })
    expect(await v.call({ type: 'audit' })).toMatchObject({ score: 100, weak: [], reused: [] })
  })

  it('refuses unsupported utility operations and malformed CSV in the test fixture', async () => {
    const v = setup()
    for (const req of [
      {
        type: 'generatePassword',
        spec: {
          mode: 'random',
          length: 20,
          upper: true,
          lower: true,
          digits: true,
          symbols: true,
          avoidAmbiguous: false
        }
      },
      { type: 'strength', password: 'synthetic' },
      { type: 'previewTotp', secret: 'SYNTHETIC' },
      { type: 'importCsv', text: 'url,name' }
    ] as const) {
      expect(await v.call(req)).toMatchObject({ type: 'error' })
    }
  })

  it('offers a new card, updates a changed one and knows a saved one', async () => {
    const v = setup()
    const card = { number: '5555 5555 5555 4444', expiry: '11/30', cardholder: 'Sam', cvv: '321' }
    const ask = (over = {}) => v.call({ type: 'cardStatus', ...card, ...over })
    expect(await ask()).toMatchObject({ status: 'new' })
    const saved = await v.call({ type: 'saveCard', ...card })
    expect(saved).toMatchObject({ type: 'saved' })
    expect(await ask()).toMatchObject({ status: 'saved' })
    expect(await ask({ expiry: '11/33' })).toMatchObject({ status: 'changed' })
    expect(await v.call({ type: 'saveCard', ...card, expiry: '11/33' })).toEqual({
      ...saved,
      id: expect.any(String)
    })
    expect(await v.call({ type: 'saveCard', ...card, expiry: '' })).toMatchObject({
      type: 'denied',
      reason: 'invalid_card'
    })
  })

  it('denies legacy CSV export without returning vault data', async () => {
    const v = setup()
    const response = await v.call({ type: 'exportCsv' })
    expect(response).toEqual({ id: response.id, type: 'denied', reason: 'export_in_desktop' })
    await v.call({ type: 'lock' })
    expect(await v.call({ type: 'exportCsv' })).toMatchObject({ type: 'denied', reason: 'locked' })
  })

  it('covered every request type in the protocol', () => {
    expect([...exercised].sort()).toEqual(Object.keys(EXPECTED_RESPONSE).sort())
  })
})

describe('stub vault: CSV import', () => {
  const header = 'url,username,password,totp,extra,name,grouping,fav'
  const row = 'https://import.test,u,p,,,Import,,0'

  it('imports and omits skip details entirely when nothing is skipped', async () => {
    const v = setup()
    const response = await v.call({ type: 'importCsv', text: `${header}\n${row}` })
    expect(response).toEqual({ id: response.id, type: 'imported', saved: 1, skipped: 0, failed: 0 })
    expect(await v.call({ type: 'list', query: 'Import' })).toMatchObject({
      entries: [{ title: 'Import' }]
    })
  })

  it('returns row details and reason counts for each skip', async () => {
    const v = setup()
    await v.call({ type: 'importCsv', text: `${header}\n${row}` })
    const response = await v.call({
      type: 'importCsv',
      text: [
        header,
        row,
        ',,,,,,,',
        'short,row',
        'https://empty.test,,,,,Empty,,0',
        'https://folder.test,u,p,,,Folder,Work,0'
      ].join('\n')
    })
    expect(response).toEqual({
      id: response.id,
      type: 'imported',
      saved: 1,
      skipped: 4,
      failed: 0,
      skippedRows: [
        { row: 2, reason: 'duplicate' },
        { row: 3, reason: 'empty_row' },
        { row: 4, reason: 'malformed_row' },
        { row: 5, reason: 'missing_credentials' }
      ],
      skipReasons: {
        duplicate: 1,
        empty_row: 1,
        malformed_row: 1,
        missing_credentials: 1
      }
    })
  })

  it('recognizes an existing item regardless of stored field order', async () => {
    const v = setup()
    await v.call({
      type: 'create',
      item: {
        password: 'p',
        username: 'u',
        urls: ['https://import.test'],
        title: 'Import',
        kind: 'login'
      }
    })
    expect(await v.call({ type: 'importCsv', text: `${header}\n${row}` })).toMatchObject({
      saved: 0,
      skipped: 1,
      skipReasons: { duplicate: 1 }
    })
  })

  it('counts repeated rows within one file as duplicates', async () => {
    const v = setup()
    expect(await v.call({ type: 'importCsv', text: `${header}\n${row}\n${row}` })).toMatchObject({
      saved: 1,
      skipped: 1,
      skippedRows: [{ row: 3, reason: 'duplicate' }],
      skipReasons: { duplicate: 1 }
    })
  })

  it('omits row details above the limit while keeping the full skip count', async () => {
    const v = setup()
    const response = await v.call({
      type: 'importCsv',
      text: `${header}\n${',,,,,,,\n'.repeat(10001)}`
    })
    if (response.type !== 'imported') {
      throw new Error('expected import response')
    }
    expect(response.skipped).toBe(10001)
    expect(response).not.toHaveProperty('skippedRows')
    expect(response.skipReasons).toEqual({ empty_row: 10001 })
  })

  it('reports file errors and respects the lock state', async () => {
    const v = setup()
    expect(await v.call({ type: 'importCsv', text: `${header}\n"open` })).toMatchObject({
      type: 'error'
    })
    await v.call({ type: 'lock' })
    expect(await v.call({ type: 'importCsv', text: `${header}\n${row}` })).toMatchObject({
      type: 'denied',
      reason: 'locked'
    })
  })
})
