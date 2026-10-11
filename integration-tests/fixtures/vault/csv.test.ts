// Synthetic Desktop fixture only. This does not validate the Desktop vault implementation.
import { describe, expect, it } from 'vitest'
import {
  LASTPASS_HEADER,
  SECURE_NOTE_URL,
  itemFromRow,
  parseLastPassCsv,
  serializeLastPassCsv,
  toCreateRequests
} from './csv'
import { escapeCell, parseCsv, serializeCsv } from './csv-format'
import {
  cardToNote,
  identityToNote,
  noteToCard,
  noteToIdentity,
  parseExpiry,
  parseNoteFields,
  parsePhone
} from './lastpass-notes'
import { parseRequest } from '../../../src/shared/vault/protocol'
import type { CardItem, IdentityItem, VaultItem } from '../../../src/shared/vault/types'

const HEADER = LASTPASS_HEADER.join(',')

describe('parseCsv', () => {
  it('splits simple rows', () => {
    expect(parseCsv('a,b\nc,d\n')).toEqual([
      ['a', 'b'],
      ['c', 'd']
    ])
  })
  it('handles quoted commas, escaped quotes and embedded newlines', () => {
    expect(parseCsv('"a,1","say ""hi""","line1\nline2"')).toEqual([
      ['a,1', 'say "hi"', 'line1\nline2']
    ])
  })
  it('handles CRLF and lone CR line endings', () => {
    expect(parseCsv('a,b\r\nc,d\re,f')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
      ['e', 'f']
    ])
  })
  it('keeps empty cells, including a trailing one', () => {
    expect(parseCsv('a,,c,\n')).toEqual([['a', '', 'c', '']])
  })
  it('strips a UTF-8 BOM', () => {
    expect(parseCsv('﻿url,name')).toEqual([['url', 'name']])
  })
  it('does not trim values (a password may have spaces)', () => {
    expect(parseCsv(' a , b ')).toEqual([[' a ', ' b ']])
  })
  it('a quote mid-cell is literal', () => {
    expect(parseCsv('ab"c,d')).toEqual([['ab"c', 'd']])
  })
  it('returns null for an unterminated quote', () => {
    expect(parseCsv('a,"open\n')).toBeNull()
  })
  it('empty input is no rows', () => {
    expect(parseCsv('')).toEqual([])
  })
})

describe('serializeCsv', () => {
  it('quotes only cells that need it', () => {
    expect(escapeCell('plain')).toBe('plain')
    expect(escapeCell('a,b')).toBe('"a,b"')
    expect(escapeCell('say "hi"')).toBe('"say ""hi"""')
    expect(escapeCell('l1\nl2')).toBe('"l1\nl2"')
    expect(escapeCell(' padded')).toBe('" padded"')
  })
  it('round-trips through parseCsv', () => {
    const rows = [
      ['a', 'b,c', '"q"'],
      ['multi\nline', '', ' x ']
    ]
    expect(parseCsv(serializeCsv(rows))).toEqual(rows)
  })
  it('no rows serializes to empty', () => {
    expect(serializeCsv([])).toBe('')
  })
})

describe('parseLastPassCsv', () => {
  it('imports a login with every column', () => {
    const csv = `${HEADER}\nhttps://example.com/login,demo,"p,w""1",JBSWY3DPEHPK3PXP,some notes,Example,Work,1\n`
    const r = parseLastPassCsv(csv)
    expect(r.skipped).toEqual([])
    expect(r.items).toEqual([
      {
        kind: 'login',
        title: 'Example',
        urls: ['https://example.com/login'],
        username: 'demo',
        password: 'p,w"1',
        totpSecret: 'JBSWY3DPEHPK3PXP',
        notes: 'some notes',
        folder: 'Work',
        favorite: true
      }
    ])
  })

  it('reads older exports without a totp column, in any column order', () => {
    const r = parseLastPassCsv(
      'name,url,password,username,extra,grouping,fav\nEx,https://a.com,pw,u,,,0\n'
    )
    expect(r.items).toEqual([
      { kind: 'login', title: 'Ex', urls: ['https://a.com'], username: 'u', password: 'pw' }
    ])
  })

  it('falls back to hostname for an untitled login, and handles no url', () => {
    const r = parseLastPassCsv(`${HEADER}\nhttps://sub.example.com/x,u,p,,,,,0\n,u2,p2,,,,,0\n`)
    expect(r.items[0]?.title).toBe('sub.example.com')
    expect(r.items[1]).toMatchObject({ title: 'Untitled login', urls: [] })
  })

  it('a non-URL url becomes the title', () => {
    expect(parseLastPassCsv(`${HEADER}\nnot a url,u,p,,,,,0\n`).items[0]?.title).toBe('not a url')
  })

  it('maps http://sn rows to secure notes with multi-line bodies', () => {
    expect(SECURE_NOTE_URL).toBe('http://sn')
    const csv = `${HEADER}\n${SECURE_NOTE_URL},,,,"line 1\nline 2",Wifi,(none),0\n`
    expect(parseLastPassCsv(csv).items).toEqual([
      { kind: 'note', title: 'Wifi', body: 'line 1\nline 2' }
    ])
  })

  it('untitled note gets a default title; url match is case-insensitive', () => {
    const r = parseLastPassCsv(`${HEADER}\nHTTP://SN,,,,body,,,0\n`)
    expect(r.items[0]).toEqual({ kind: 'note', title: 'Untitled note', body: 'body' })
  })

  it('maps a Credit Card note to a card item', () => {
    const extra =
      'NoteType:Credit Card\nLanguage:en-US\nName on Card:Demo User\nType:Visa\nNumber:4111 1111 1111 1111\nSecurity Code:123\nStart Date:,\nExpiration Date:March,2030\nNotes:'
    const r = parseLastPassCsv(
      serializeCsv([
        [...LASTPASS_HEADER],
        ['http://sn', '', '', '', extra, 'My Visa', 'Cards', '1']
      ])
    )
    expect(r.items).toEqual([
      {
        kind: 'card',
        title: 'My Visa',
        cardholder: 'Demo User',
        number: '4111111111111111',
        expMonth: 3,
        expYear: 2030,
        cvv: '123',
        brand: 'Visa',
        folder: 'Cards',
        favorite: true
      }
    ])
  })

  it('keeps an unparseable card as a note so no data is lost', () => {
    const extra = 'NoteType:Credit Card\nNumber:12\nExpiration Date:soon'
    const r = parseLastPassCsv(
      serializeCsv([[...LASTPASS_HEADER], ['http://sn', '', '', '', extra, 'Bad', '', '0']])
    )
    expect(r.items).toEqual([{ kind: 'note', title: 'Bad', body: extra }])
  })

  it('maps an Address note to an identity item', () => {
    const extra = [
      'NoteType:Address',
      'Language:en-US',
      'First Name:Demo',
      'Middle Name:Q',
      'Last Name:User',
      'Company:Demo Co',
      'Address 1:1 Main St',
      'Address 2:Apt 2',
      'Address 3:Rear',
      'City / Town:Springfield',
      'County:Sangamon',
      'State:',
      'Zip / Postal Code:62701',
      'Country:US',
      'Email Address:demo@example.com',
      'Phone:{"num":"5550100","ext":"","cc3l":"USA"}',
      'Notes:first\nsecond'
    ].join('\n')
    const r = parseLastPassCsv(
      serializeCsv([[...LASTPASS_HEADER], ['http://sn', '', '', '', extra, 'Home', '', '0']])
    )
    expect(r.items).toEqual([
      {
        kind: 'identity',
        title: 'Home',
        fullName: 'Demo Q User',
        email: 'demo@example.com',
        phone: '5550100',
        address1: '1 Main St',
        address2: 'Apt 2, Rear',
        city: 'Springfield',
        region: 'Sangamon',
        postalCode: '62701',
        country: 'US',
        company: 'Demo Co'
      }
    ])
  })

  it('other note types stay notes', () => {
    const extra = 'NoteType:Passport\nNumber:X1'
    const r = parseLastPassCsv(
      serializeCsv([[...LASTPASS_HEADER], ['http://sn', '', '', '', extra, 'P', '', '0']])
    )
    expect(r.items[0]).toEqual({ kind: 'note', title: 'P', body: extra })
  })

  it('skips blank rows with their row numbers', () => {
    const r = parseLastPassCsv(
      `${HEADER}\nhttps://a.com,u,p,,,A,,0\n,,,,,,,\nhttps://b.com,u,p,,,B,,0\n`
    )
    expect(r.items).toHaveLength(2)
    expect(r.skipped).toEqual([{ row: 3, reason: 'empty_row' }])
  })

  it('keeps credential-free items for the Desktop plan and skips malformed rows', () => {
    const result = parseLastPassCsv(
      `${HEADER}\nhttps://a.com,u,p,,,A,,0\nshort,row\nhttps://b.com,,,,,B,,0`
    )
    expect(result.itemRows).toEqual([2, 4])
    expect(result.skipped).toEqual([{ row: 3, reason: 'malformed_row' }])
  })

  it('classifies blank rows before width checks and preserves whitespace credentials', () => {
    const result = parseLastPassCsv(
      `${HEADER}\n , \nshort,row\nhttps://a.test, ,,,,A,,0\nhttp://sn,,,,,Empty note,,0`
    )
    expect(result.skipped).toEqual([
      { row: 2, reason: 'empty_row' },
      { row: 3, reason: 'malformed_row' }
    ])
    expect(result.itemRows).toEqual([4, 5])
    expect(result.items[0]).toMatchObject({ kind: 'login', username: ' ', password: '' })
    expect(result.items[1]).toEqual({ kind: 'note', title: 'Empty note', body: '' })
  })

  it('reports a file with no recognisable header', () => {
    expect(parseLastPassCsv('a,b,c\n1,2,3')).toEqual({
      items: [],
      itemRows: [],
      skipped: [],
      error: 'missing_header'
    })
    expect(parseLastPassCsv('')).toMatchObject({ error: 'missing_header' })
  })

  it('reports an unterminated quote', () => {
    expect(parseLastPassCsv(`${HEADER}\n"oops`)).toMatchObject({ error: 'unterminated_quote' })
  })

  it('skips a row that does not validate', () => {
    const big = 'x'.repeat(1_000_001)
    const r = parseLastPassCsv(`${HEADER}\nhttps://a.com,u,${big},,,A,,0\n`)
    expect(r.items).toEqual([])
    expect(r.skipped).toEqual([{ row: 2, reason: 'invalid_item' }])
  })

  it('every imported item is a valid create frame', () => {
    const r = parseLastPassCsv(`${HEADER}\nhttps://a.com,u,p,,,A,,0\nhttp://sn,,,,n,N,,0\n`)
    let n = 0
    const frames = toCreateRequests(r.items, () => `id${(n += 1)}`)
    expect(frames.map((f) => f.id)).toEqual(['id1', 'id2'])
    for (const f of frames) {
      expect(parseRequest(f)).toEqual(f)
    }
  })

  it('toCreateRequests defaults to random ids', () => {
    const [a, b] = toCreateRequests([
      { kind: 'note', title: 'a', body: '' },
      { kind: 'note', title: 'b', body: '' }
    ])
    expect(a?.id).not.toBe(b?.id)
  })
})

describe('itemFromRow', () => {
  it('ignores the (none) grouping and fav 0', () => {
    const item = itemFromRow({
      url: 'https://a.com',
      username: 'u',
      password: 'p',
      totp: '',
      extra: '',
      name: 'A',
      grouping: '(none)',
      fav: '0'
    })
    expect(item).toEqual({
      kind: 'login',
      title: 'A',
      urls: ['https://a.com'],
      username: 'u',
      password: 'p'
    })
  })
})

describe('serializeLastPassCsv round trip', () => {
  const items: VaultItem[] = [
    {
      kind: 'login',
      title: 'Example',
      urls: ['https://example.com'],
      username: 'demo',
      password: 'p,"w"\n2',
      totpSecret: 'JBSWY3DPEHPK3PXP',
      notes: 'n',
      folder: 'Work',
      favorite: true
    },
    { kind: 'login', title: 'Bare', urls: [], username: '', password: 'x' },
    { kind: 'note', title: 'Wifi', body: 'ssid\npass' },
    {
      kind: 'card',
      title: 'Visa',
      cardholder: 'Demo User',
      number: '4111111111111111',
      expMonth: 7,
      expYear: 2031,
      cvv: '999',
      brand: 'Visa'
    },
    {
      kind: 'identity',
      title: 'Home',
      fullName: 'Demo User',
      email: 'demo@example.com',
      phone: '5550100',
      address1: '1 Main St',
      address2: 'Apt 2',
      city: 'Springfield',
      region: 'IL',
      postalCode: '62701',
      country: 'US',
      company: 'Demo Co'
    }
  ]

  it('writes the LastPass header first', () => {
    expect(serializeLastPassCsv([]).split('\n')[0]).toBe(HEADER)
  })

  it('every kind survives export then import unchanged', () => {
    const r = parseLastPassCsv(serializeLastPassCsv(items))
    expect(r.skipped).toEqual([])
    expect(r.items).toEqual(items)
  })
})

describe('lastpass structured notes', () => {
  it('parseNoteFields returns null for a plain note', () => {
    expect(parseNoteFields('just text')).toBeNull()
  })
  it('parseNoteFields skips lines without a colon and keeps Notes to the end', () => {
    const f = parseNoteFields('NoteType:X\ngarbage\nA:1\nNotes:x\ny:z')
    expect(f?.get('A')).toBe('1')
    expect(f?.get('Notes')).toBe('x\ny:z')
    expect(f?.has('y')).toBe(false)
  })

  it.each([
    ['January,2027', { month: 1, year: 2027 }],
    ['January2027', { month: 1, year: 2027 }],
    ['January 2027', { month: 1, year: 2027 }],
    ['January , 2027', { month: 1, year: 2027 }],
    ['  January\t,\t2027  ', { month: 1, year: 2027 }],
    ['January\t27', { month: 1, year: 2027 }],
    ['december, 30', { month: 12, year: 2030 }],
    ['01/2027', { month: 1, year: 2027 }],
    ['9/27', { month: 9, year: 2027 }],
    ['2027-11', { month: 11, year: 2027 }]
  ])('parseExpiry %s', (raw, expected) => {
    expect(parseExpiry(raw)).toEqual(expected)
  })
  it.each(['', ',', 'Smarch,2027', '13/2027', '0/27', 'soon'])('parseExpiry rejects %j', (raw) => {
    expect(parseExpiry(raw)).toBeNull()
  })

  it('rejects a large malformed expiry without excessive backtracking', () => {
    const raw = `January${' '.repeat(200_000)}x`
    const start = process.cpuUsage()
    expect(parseExpiry(raw)).toBeNull()
    const elapsed = process.cpuUsage(start)
    // A generous one-second CPU budget tolerates CI load; the overlapping pattern used
    // many seconds for this valid-size CSV field. No timers or parser internals are mocked.
    expect(elapsed.user + elapsed.system).toBeLessThan(1_000_000)
  })

  it('parsePhone handles JSON, plain, and malformed JSON', () => {
    expect(parsePhone('{"num":"123"}')).toBe('123')
    expect(parsePhone('{"num":5}')).toBe('')
    expect(parsePhone('{broken')).toBe('{broken')
    expect(parsePhone('555 0100')).toBe('555 0100')
  })

  it('card note round-trips', () => {
    const card: CardItem = {
      kind: 'card',
      title: 'T',
      cardholder: 'A B',
      number: '5555555555554444',
      expMonth: 2,
      expYear: 2029,
      cvv: ''
    }
    const fields = parseNoteFields(cardToNote(card))
    expect(fields && noteToCard(fields, 'T')).toEqual(card)
  })

  it('identity with a single-word name and no company round-trips', () => {
    const id: IdentityItem = {
      kind: 'identity',
      title: 'T',
      fullName: 'Cher',
      email: '',
      phone: '',
      address1: '',
      address2: '',
      city: '',
      region: '',
      postalCode: '',
      country: ''
    }
    const fields = parseNoteFields(identityToNote(id))
    expect(fields && noteToIdentity(fields, 'T')).toEqual(id)
  })
})
