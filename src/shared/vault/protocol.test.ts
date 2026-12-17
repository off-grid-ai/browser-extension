import { DEFAULT_SPEC } from './generator-options'
import { describe, expect, it } from 'vitest'
import {
  EXPECTED_RESPONSE,
  NATIVE_HOST_NAME,
  VAULT_PROTOCOL_VERSION,
  isOrigin,
  isResponseFor,
  parseRequest,
  parseResponse,
  type VaultItem,
  type VaultRequest,
  type VaultRequestType,
  type VaultResponse
} from './protocol'
import { MAX_ARRAY_LENGTH, MAX_STRING_LENGTH } from './validate'

const login: VaultItem = {
  kind: 'login',
  title: 'Example',
  urls: ['https://example.com/login'],
  username: 'demo@example.com',
  password: 'correct horse',
  totpSecret: 'JBSWY3DPEHPK3PXP',
  notes: 'demo',
  folder: 'Work',
  favorite: true
}
const note: VaultItem = { kind: 'note', title: 'Wifi', body: 'line1\nline2' }
const card: VaultItem = {
  kind: 'card',
  title: 'Visa',
  cardholder: 'Demo User',
  number: '4111111111111111',
  expMonth: 12,
  expYear: 2030,
  cvv: '123',
  brand: 'Visa'
}
const identity: VaultItem = {
  kind: 'identity',
  title: 'Home',
  fullName: 'Demo User',
  email: 'demo@example.com',
  phone: '+1 555 0100',
  address1: '1 Main St',
  address2: '',
  city: 'Springfield',
  region: 'IL',
  postalCode: '62701',
  country: 'US',
  company: 'Demo Co'
}

const VALID_REQUESTS: Record<VaultRequestType, VaultRequest> = {
  generatePassword: { id: 'gen', type: 'generatePassword', spec: DEFAULT_SPEC },
  strength: { id: 'str', type: 'strength', password: 'test' },
  importCsv: { id: 'imp', type: 'importCsv', text: 'csv' },
  exportCsv: { id: 'exp', type: 'exportCsv' },
  previewTotp: { id: 'tot', type: 'previewTotp', secret: 'ABC' },
  hello: { id: '1', type: 'hello', version: 1, extensionId: 'abc' },
  status: { id: '2', type: 'status' },
  requestUnlock: { id: '3', type: 'requestUnlock' },
  lock: { id: '4', type: 'lock' },
  match: { id: '5', type: 'match', origin: 'https://example.com' },
  reveal: { id: '6', type: 'reveal', uuid: 'u1', origin: 'https://example.com' },
  list: { id: '7', type: 'list', kind: 'card', query: 'visa' },
  get: { id: '8', type: 'get', uuid: 'u1' },
  create: { id: '9', type: 'create', item: login },
  update: { id: '10', type: 'update', uuid: 'u1', item: card },
  delete: { id: '11', type: 'delete', uuid: 'u1' },
  share: { id: '11s', type: 'share', uuid: 'u1' },
  saveLogin: {
    id: '12',
    type: 'saveLogin',
    origin: 'https://example.com',
    username: 'demo',
    password: 'pw'
  },
  loginStatus: {
    id: '12b',
    type: 'loginStatus',
    origin: 'https://example.com',
    username: 'demo',
    password: 'pw'
  },
  cardStatus: {
    id: '12c',
    type: 'cardStatus',
    number: '4111 1111 1111 1111',
    expiry: '12/29',
    cardholder: 'Sam Demo',
    cvv: '123'
  },
  saveCard: {
    id: '12d',
    type: 'saveCard',
    number: '4111111111111111',
    expiry: '12/2029',
    cardholder: '',
    cvv: ''
  },
  generateTotp: { id: '13', type: 'generateTotp', uuid: 'u1', origin: 'https://example.com' },
  audit: { id: '14', type: 'audit' },
  pairingCode: { id: '15', type: 'pairingCode' }
}

const VALID_RESPONSES: VaultResponse[] = [
  { id: 'new', type: 'password', password: 'example' },
  { id: 'new', type: 'strength', value: { score: 1, label: 'Weak', entropyBits: 30 } },
  { id: 'new', type: 'imported', saved: 2, skipped: 1, failed: 0 },
  { id: 'new', type: 'exported', text: 'csv', count: 2 },
  { id: 'a', type: 'status', state: 'locked' },
  { id: 'a', type: 'status', state: 'not_paired' },
  { id: 'a', type: 'status', state: 'unlocked', kinds: ['login', 'key', 'a-later-kind'] },
  {
    id: 'a',
    type: 'matches',
    entries: [{ uuid: 'u1', title: 'Example', username: 'demo', kind: 'login' }]
  },
  { id: 'a', type: 'credential', username: 'demo', password: 'pw' },
  { id: 'a', type: 'credential', username: 'demo', password: 'pw', totp: '123456' },
  {
    id: 'a',
    type: 'items',
    entries: [
      { uuid: 'u1', kind: 'login', title: 'Ex', subtitle: 'demo', favorite: false },
      {
        uuid: 'u2',
        kind: 'card',
        title: 'Visa',
        subtitle: '**** 1111',
        folder: 'F',
        favorite: true
      }
    ]
  },
  { id: 'a', type: 'item', uuid: 'u1', item: login },
  { id: 'a', type: 'item', uuid: 'u2', item: note },
  { id: 'a', type: 'item', uuid: 'u3', item: card },
  { id: 'a', type: 'item', uuid: 'u4', item: identity },
  { id: 'a', type: 'saved', uuid: 'u1' },
  { id: 'a', type: 'loginStatus', status: 'changed' },
  { id: 'a', type: 'deleted' },
  { id: 'a', type: 'shareShown', uuid: 'u1' },
  { id: 'a', type: 'totp', code: '12345678', expiresAt: 1_700_000_000_000 },
  { id: 'a', type: 'audit', weak: ['u1'], reused: [['u2', 'u3']], old: [], score: 72 },
  { id: 'a', type: 'pairing', code: 'apple-river-stone-cloud-maple-tiger' },
  { id: 'a', type: 'denied', reason: 'origin_mismatch' },
  { id: 'a', type: 'error', message: 'boom' }
]

describe('protocol constants', () => {
  it('pins the host name and version the desktop installs against', () => {
    expect(NATIVE_HOST_NAME).toBe('co.getoffgridai.proxy')
    expect(VAULT_PROTOCOL_VERSION).toBe(1)
  })
})

describe('isOrigin', () => {
  it.each(['https://example.com', 'http://localhost:3000', 'https://[::1]:8443'])(
    'accepts %s',
    (o) => expect(isOrigin(o)).toBe(true)
  )
  it.each([
    'https://example.com/',
    'https://example.com/path',
    'HTTPS://EXAMPLE.COM',
    'ftp://example.com',
    'not a url',
    42,
    null
  ])('rejects %s', (o) => expect(isOrigin(o)).toBe(false))
})

describe('parseRequest', () => {
  it.each(Object.entries(VALID_REQUESTS))('round-trips a valid %s frame', (_t, frame) => {
    expect(parseRequest(JSON.parse(JSON.stringify(frame)))).toEqual(frame)
  })

  it('accepts list with no filters', () => {
    expect(parseRequest({ id: 'x', type: 'list' })).toEqual({ id: 'x', type: 'list' })
  })

  it('drops unknown fields instead of passing them through', () => {
    expect(parseRequest({ id: 'x', type: 'status', smuggled: 'secret' })).toEqual({
      id: 'x',
      type: 'status'
    })
  })

  it.each([
    ['non-object', 'status'],
    ['array', [1]],
    ['null', null],
    ['missing id', { type: 'status' }],
    ['empty id', { id: '', type: 'status' }],
    ['numeric type', { id: 'x', type: 1 }],
    ['unknown type', { id: 'x', type: 'dump' }],
    ['prototype key as type', { id: 'x', type: 'toString' }],
    ['hello wrong version', { id: 'x', type: 'hello', version: 2, extensionId: 'a' }],
    ['hello no extensionId', { id: 'x', type: 'hello', version: 1 }],
    ['match path in origin', { id: 'x', type: 'match', origin: 'https://a.com/login' }],
    ['match javascript origin', { id: 'x', type: 'match', origin: 'javascript:alert(1)' }],
    ['reveal no uuid', { id: 'x', type: 'reveal', origin: 'https://a.com' }],
    ['reveal no origin', { id: 'x', type: 'reveal', uuid: 'u' }],
    ['generateTotp bad origin', { id: 'x', type: 'generateTotp', uuid: 'u', origin: 'a.com' }],
    ['list bad kind', { id: 'x', type: 'list', kind: 'secret' }],
    ['list bad query', { id: 'x', type: 'list', query: 5 }],
    ['get no uuid', { id: 'x', type: 'get' }],
    ['delete empty uuid', { id: 'x', type: 'delete', uuid: '' }],
    ['create bad item', { id: 'x', type: 'create', item: { kind: 'login' } }],
    ['update no uuid', { id: 'x', type: 'update', item: note }],
    ['update bad item', { id: 'x', type: 'update', uuid: 'u', item: null }],
    [
      'saveLogin empty password',
      { id: 'x', type: 'saveLogin', origin: 'https://a.com', username: 'u', password: '' }
    ],
    [
      'saveLogin bad username',
      { id: 'x', type: 'saveLogin', origin: 'https://a.com', username: 1, password: 'p' }
    ]
  ])('rejects %s', (_name, raw) => {
    expect(parseRequest(raw)).toBeNull()
  })
})

describe('item validation (via create)', () => {
  const create = (item: unknown): unknown => parseRequest({ id: 'x', type: 'create', item })

  it.each([
    ['unknown kind', { ...note, kind: 'passport' }],
    ['missing title', { kind: 'note', body: 'b' }],
    ['bad folder', { ...note, folder: 3 }],
    ['bad favorite', { ...note, favorite: 'yes' }],
    ['note body not string', { kind: 'note', title: 't', body: 1 }],
    ['login urls not array', { ...login, urls: 'https://a.com' }],
    ['login url not string', { ...login, urls: [1] }],
    ['login missing password', { kind: 'login', title: 't', urls: [], username: 'u' }],
    ['login bad totp', { ...login, totpSecret: 1 }],
    ['login bad notes', { ...login, notes: false }],
    ['card number with spaces', { ...card, number: '4111 1111 1111 1111' }],
    ['card number too long', { ...card, number: '4'.repeat(20) }],
    ['card number letters', { ...card, number: 'abcd' }],
    ['card cvv letters', { ...card, cvv: 'abc' }],
    ['card cvv too long', { ...card, cvv: '12345' }],
    ['card month 13', { ...card, expMonth: 13 }],
    ['card month 0', { ...card, expMonth: 0 }],
    ['card month fractional', { ...card, expMonth: 1.5 }],
    ['card year 3 digits', { ...card, expYear: 999 }],
    ['card brand not string', { ...card, brand: 1 }],
    ['card missing cardholder', { ...card, cardholder: undefined }],
    ['identity missing city', { ...identity, city: undefined }],
    ['identity bad company', { ...identity, company: 7 }],
    ['oversize string', { ...note, body: 'x'.repeat(MAX_STRING_LENGTH + 1) }],
    ['oversize array', { ...login, urls: new Array(MAX_ARRAY_LENGTH + 1).fill('a') }]
  ])('rejects %s', (_name, item) => {
    expect(create(item)).toBeNull()
  })

  it('accepts a card Desktop stored without its number', () => {
    expect(create({ ...card, number: '' })).not.toBeNull()
  })

  it.each(['', '4', '4111', '4'.repeat(19)])(
    'accepts a stored card number %j in requests and Desktop replies',
    (number) => {
      const item = { ...card, number }
      expect(create(item)).toEqual({ id: 'x', type: 'create', item })
      const reply = { id: 'x', type: 'item', uuid: 'u3', item }
      expect(parseResponse(reply)).toEqual(reply)
    }
  )

  it.each(['', '1', '12', '123', '1234'])('accepts a stored CVV %j', (cvv) => {
    expect(create({ ...card, cvv })).not.toBeNull()
  })

  it('accepts a card with an empty cvv and no brand', () => {
    const { brand: _b, ...noBrand } = card as { brand: string }
    expect(create({ ...noBrand, cvv: '' })).not.toBeNull()
  })

  it('accepts an identity without company', () => {
    const { company: _c, ...rest } = identity as { company: string }
    expect(create(rest)).toEqual({ id: 'x', type: 'create', item: rest })
  })
})

describe('parseResponse', () => {
  it.each(VALID_RESPONSES.map((r) => [r.type, r] as const))('round-trips a valid %s', (_t, r) => {
    expect(parseResponse(JSON.parse(JSON.stringify(r)))).toEqual(r)
  })

  it('a match entry never carries a password, even if the desktop sends one', () => {
    const parsed = parseResponse({
      id: 'a',
      type: 'matches',
      entries: [{ uuid: 'u', title: 't', username: 'n', kind: 'login', password: 'leak' }]
    })
    expect(JSON.stringify(parsed)).not.toContain('leak')
  })

  it('a list summary never carries a password, even if the desktop sends one', () => {
    const parsed = parseResponse({
      id: 'a',
      type: 'items',
      entries: [
        { uuid: 'u', kind: 'login', title: 't', subtitle: 's', favorite: false, password: 'leak' }
      ]
    })
    expect(JSON.stringify(parsed)).not.toContain('leak')
  })

  it('skips a kind a newer desktop added and keeps the rows it knows', () => {
    const login = { uuid: 'l', title: 'Shop', username: 'sam', kind: 'login' }
    const login2 = { uuid: 'l', kind: 'login', title: 'Shop', subtitle: 'sam', favorite: false }
    const newer = { uuid: 'a', title: 'GitHub', username: 'sam', kind: 'passkey' }
    const newer2 = {
      uuid: 'a',
      kind: 'passkey',
      title: 'GitHub',
      subtitle: '',
      favorite: false
    }
    expect(parseResponse({ id: 'a', type: 'matches', entries: [newer, login] })).toEqual({
      id: 'a',
      type: 'matches',
      entries: [login]
    })
    expect(parseResponse({ id: 'a', type: 'items', entries: [login2, newer2] })).toEqual({
      id: 'a',
      type: 'items',
      entries: [login2]
    })
  })

  it.each([
    ['not an object', 'x'],
    ['no id', { type: 'deleted' }],
    ['unknown type', { id: 'a', type: 'credentials' }],
    ['status bad state', { id: 'a', type: 'status', state: 'open' }],
    ['matches not array', { id: 'a', type: 'matches', entries: {} }],
    [
      'match entry no uuid',
      { id: 'a', type: 'matches', entries: [{ title: 't', username: 'u', kind: 'login' }] }
    ],
    [
      'match entry kind not a string',
      { id: 'a', type: 'matches', entries: [{ uuid: 'u', title: 't', username: 'u', kind: 1 }] }
    ],
    ['match entry not object', { id: 'a', type: 'matches', entries: [null] }],
    ['credential no password', { id: 'a', type: 'credential', username: 'u' }],
    [
      'credential bad totp',
      { id: 'a', type: 'credential', username: 'u', password: 'p', totp: '12ab56' }
    ],
    [
      'credential totp not string',
      { id: 'a', type: 'credential', username: 'u', password: 'p', totp: 123456 }
    ],
    ['items bad summary', { id: 'a', type: 'items', entries: [{ uuid: 'u' }] }],
    ['summary not object', { id: 'a', type: 'items', entries: ['u'] }],
    [
      'summary no favorite',
      { id: 'a', type: 'items', entries: [{ uuid: 'u', kind: 'note', title: 't', subtitle: '' }] }
    ],
    [
      'summary bad folder',
      {
        id: 'a',
        type: 'items',
        entries: [{ uuid: 'u', kind: 'note', title: 't', subtitle: '', favorite: true, folder: 1 }]
      }
    ],
    ['item no uuid', { id: 'a', type: 'item', item: note }],
    ['item bad item', { id: 'a', type: 'item', uuid: 'u', item: 'note' }],
    ['saved no uuid', { id: 'a', type: 'saved' }],
    ['totp 5 digits', { id: 'a', type: 'totp', code: '12345', expiresAt: 1 }],
    ['totp bad expiry', { id: 'a', type: 'totp', code: '123456', expiresAt: -1 }],
    ['totp float expiry', { id: 'a', type: 'totp', code: '123456', expiresAt: 1.5 }],
    ['audit score > 100', { id: 'a', type: 'audit', weak: [], reused: [], old: [], score: 101 }],
    [
      'audit reused singleton group',
      { id: 'a', type: 'audit', weak: [], reused: [['u']], old: [], score: 1 }
    ],
    [
      'audit weak empty uuid',
      { id: 'a', type: 'audit', weak: [''], reused: [], old: [], score: 1 }
    ],
    ['audit old missing', { id: 'a', type: 'audit', weak: [], reused: [], score: 1 }],
    ['pairing 5 words', { id: 'a', type: 'pairing', code: 'a-b-c-d-e' }],
    ['pairing uppercase', { id: 'a', type: 'pairing', code: 'A-b-c-d-e-f' }],
    ['pairing not string', { id: 'a', type: 'pairing', code: 1 }],
    ['denied empty reason', { id: 'a', type: 'denied', reason: '' }],
    ['error no message', { id: 'a', type: 'error' }]
  ])('rejects %s', (_name, raw) => {
    expect(parseResponse(raw)).toBeNull()
  })
})

describe('request/response pairing', () => {
  it('every request type has an expected response type the parser knows', () => {
    for (const type of Object.keys(VALID_REQUESTS) as VaultRequestType[]) {
      const expected = EXPECTED_RESPONSE[type]
      expect(VALID_RESPONSES.some((r) => r.type === expected)).toBe(true)
    }
  })

  it('accepts the success type, denied and error for any request', () => {
    expect(
      isResponseFor('reveal', { id: 'a', type: 'credential', username: '', password: 'p' })
    ).toBe(true)
    expect(isResponseFor('reveal', { id: 'a', type: 'denied', reason: 'locked' })).toBe(true)
    expect(isResponseFor('reveal', { id: 'a', type: 'error', message: 'x' })).toBe(true)
  })

  it('keeps the mirrored legacy export contract and accepts Desktop refusal', () => {
    expect(parseRequest(VALID_REQUESTS.exportCsv)).toEqual(VALID_REQUESTS.exportCsv)
    const denied = { id: 'exp', type: 'denied', reason: 'export_in_desktop' } as const
    expect(parseResponse(denied)).toEqual(denied)
    expect(isResponseFor('exportCsv', denied)).toBe(true)
  })

  it('rejects a credential answering a match (secrets must only follow reveal)', () => {
    expect(
      isResponseFor('match', { id: 'a', type: 'credential', username: '', password: 'p' })
    ).toBe(false)
  })
})

describe('import response details', () => {
  const response = { id: 'i', type: 'imported', saved: 2, skipped: 1, failed: 0 }

  it('preserves all reasons and optional fields', () => {
    const reasons = [
      'empty_row',
      'invalid_item',
      'malformed_row',
      'missing_credentials',
      'duplicate'
    ]
    const frame = {
      ...response,
      skippedRows: reasons.map((reason, index) => ({ row: index + 2, reason })),
      skipReasons: Object.fromEntries(reasons.map((reason) => [reason, 1]))
    }
    expect(parseResponse(frame)).toEqual(frame)
    expect(parseResponse(response)).toEqual(response)
    expect(parseResponse({ ...response, skippedRows: [] })).toEqual({
      ...response,
      skippedRows: []
    })
    expect(parseResponse({ ...response, skipReasons: {} })).toEqual({
      ...response,
      skipReasons: {}
    })
  })

  it('accepts counts and row numbers through MAX_SAFE_INTEGER', () => {
    const frame = {
      ...response,
      saved: Number.MAX_SAFE_INTEGER,
      skipped: 10001,
      failed: Number.MAX_SAFE_INTEGER,
      skippedRows: [{ row: Number.MAX_SAFE_INTEGER, reason: 'duplicate' }],
      skipReasons: { duplicate: Number.MAX_SAFE_INTEGER }
    }
    expect(parseResponse(frame)).toEqual(frame)
  })

  it.each([
    { skippedRows: null },
    { skippedRows: {} },
    { skippedRows: [null] },
    { skippedRows: [{ row: 2, reason: 'unknown' }] },
    ...[0, 1, -1, 2.5, '2', Number.MAX_SAFE_INTEGER + 1].map((row) => ({
      skippedRows: [{ row, reason: 'duplicate' }]
    })),
    { skipReasons: null },
    { skipReasons: [] },
    { skipReasons: { unknown: 1 } },
    ...[-1, 1.5, '1', Number.MAX_SAFE_INTEGER + 1, Infinity, NaN].flatMap((count) => [
      { skipReasons: { duplicate: count } },
      { saved: count },
      { skipped: count },
      { failed: count }
    ])
  ])('rejects invalid import fields %j', (fields) => {
    expect(parseResponse({ ...response, ...fields })).toBeNull()
  })
})

describe('share', () => {
  it('asks the desktop to open Share for an item, and reads its answer', () => {
    expect(parseRequest({ id: 'r', type: 'share', uuid: 'abc' })).toEqual({
      id: 'r',
      type: 'share',
      uuid: 'abc'
    })
    expect(parseRequest({ id: 'r', type: 'share', uuid: '' })).toBeNull()
    expect(parseResponse({ id: 'r', type: 'shareShown', uuid: 'abc' })).toEqual({
      id: 'r',
      type: 'shareShown',
      uuid: 'abc'
    })
    expect(parseResponse({ id: 'r', type: 'shareShown' })).toBeNull()
  })
})
