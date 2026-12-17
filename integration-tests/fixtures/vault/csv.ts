// Synthetic Desktop fixture only. This does not validate the Desktop vault implementation.
// LastPass CSV import/export.
//
// Header: url,username,password,totp,extra,name,grouping,fav (older exports lack totp;
// columns are looked up by name, not position). Rows with url `http://sn` are secure notes;
// structured card/address notes become card/identity items (lastpass-notes.ts).
//
// Import produces protocol items for `create` frames sent to the desktop. Nothing is
// persisted in the extension, and every produced item goes through parseItem, the same
// validator the protocol uses, so an import cannot create something the wire would reject.

import { parseCsv, serializeCsv } from './csv-format'
import { parseItem } from '../../../src/shared/vault/items'
import {
  NOTE_TYPE_ADDRESS,
  NOTE_TYPE_CARD,
  cardToNote,
  identityToNote,
  noteToCard,
  noteToIdentity,
  parseNoteFields
} from './lastpass-notes'
import type { ImportSkipReason, VaultItem, VaultRequest } from '../../../src/shared/vault/types'

export const LASTPASS_HEADER = [
  'url',
  'username',
  'password',
  'totp',
  'extra',
  'name',
  'grouping',
  'fav'
] as const
type Column = (typeof LASTPASS_HEADER)[number]

/** The url LastPass gives every secure note. */
export const SECURE_NOTE_URL = 'http://sn' // NOSONAR: LastPass CSV type marker; never a network address.
/** Columns an export must have for us to read it at all. */
const REQUIRED: readonly Column[] = ['url', 'username', 'password', 'name']

export type SkipReason = ImportSkipReason

export interface ImportResult {
  readonly items: VaultItem[]
  /** CSV row for each successfully parsed item. */
  readonly itemRows: number[]
  /** Original notes and unknown columns, retained for Desktop import. */
  readonly sources?: { row: number; rawNotes: string; extraNotes: string }[]
  /** 1-based CSV row numbers (header is row 1) that produced no item, and why. */
  readonly skipped: { readonly row: number; readonly reason: SkipReason }[]
  /** Set when the file could not be read at all. */
  readonly error?: 'unterminated_quote' | 'missing_header'
}

type Row = Readonly<Record<Column, string>>

function hostOf(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return ''
  }
}

function folderOf(grouping: string): string | undefined {
  const g = grouping.trim()
  return g === '' || g === '(none)' ? undefined : g
}

function decorate(item: VaultItem, row: Row): VaultItem {
  const folder = folderOf(row.grouping)
  return {
    ...item,
    ...(folder === undefined ? {} : { folder }),
    ...(row.fav === '1' ? { favorite: true } : {})
  }
}

function noteFromRow(row: Row): VaultItem {
  const title = row.name || 'Untitled note'
  const fields = parseNoteFields(row.extra)
  const type = fields?.get('NoteType')
  if (fields && type === NOTE_TYPE_CARD) {
    const card = noteToCard(fields, title)
    if (card !== null) {
      return card
    }
  }
  if (fields && type === NOTE_TYPE_ADDRESS) {
    return noteToIdentity(fields, title)
  }
  return { kind: 'note', title, body: row.extra }
}

function loginFromRow(row: Row): VaultItem {
  return {
    kind: 'login',
    title: row.name || hostOf(row.url) || row.url || 'Untitled login',
    urls: row.url === '' ? [] : row.url.split(/(?:\r\n|[\r\n]|[;,]\s*(?=https?:\/\/))/),
    username: row.username,
    password: row.password,
    ...(row.totp === '' ? {} : { totpSecret: row.totp }),
    ...(row.extra === '' ? {} : { notes: row.extra })
  }
}

/** Map one CSV row to an item. Exported for direct testing of the mapping. */
export function itemFromRow(row: Row): VaultItem | null {
  const base =
    row.url.trim().toLowerCase() === SECURE_NOTE_URL ? noteFromRow(row) : loginFromRow(row)
  return parseItem(decorate(base, row))
}

function rowObject(cells: readonly string[], index: ReadonlyMap<Column, number>): Row {
  const out = {} as Record<Column, string>
  for (const col of LASTPASS_HEADER) {
    const i = index.get(col)
    out[col] = i === undefined ? '' : (cells[i] ?? '')
  }
  return out
}

function headerIndex(header: readonly string[]): Map<Column, number> | null {
  const index = new Map<Column, number>()
  header.forEach((h, i) => {
    const col = LASTPASS_HEADER.find((c) => c === h.trim().toLowerCase())
    if (col !== undefined && !index.has(col)) {
      index.set(col, i)
    }
  })
  return REQUIRED.every((c) => index.has(c)) ? index : null
}

const isBlank = (cells: readonly string[]): boolean => cells.every((c) => c.trim() === '')

function sourceNotes(row: Row, extraNotes: string): string {
  const noteFields =
    row.url.trim().toLowerCase() === SECURE_NOTE_URL
      ? [
          row.username && `Username: ${row.username}`,
          row.password && `Password: ${row.password}`,
          row.totp && `TOTP secret: ${row.totp}`
        ]
          .filter(Boolean)
          .join('\n')
      : ''
  return [extraNotes, noteFields].filter(Boolean).join('\n')
}

export function parseLastPassCsv(text: string): ImportResult {
  const rows = parseCsv(text)
  if (rows === null) {
    return { items: [], itemRows: [], skipped: [], error: 'unterminated_quote' }
  }
  const index = headerIndex(rows[0] ?? [])
  if (index === null) {
    return { items: [], itemRows: [], skipped: [], error: 'missing_header' }
  }
  const items: VaultItem[] = []
  const itemRows: number[] = []
  const sources: NonNullable<ImportResult['sources']> = []
  const skipped: { row: number; reason: SkipReason }[] = []
  rows.slice(1).forEach((cells, i) => {
    const rowNumber = i + 2
    if (isBlank(cells)) {
      skipped.push({ row: rowNumber, reason: 'empty_row' })
      return
    }
    if (cells.length !== rows[0]?.length) {
      skipped.push({ row: rowNumber, reason: 'malformed_row' })
      return
    }
    const row = rowObject(cells, index)
    const item = itemFromRow(row)
    if (item === null) {
      skipped.push({ row: rowNumber, reason: 'invalid_item' })
    } else {
      items.push(item)
      itemRows.push(rowNumber)
      const known = new Set(index.values())
      const extraNotes = cells
        .flatMap((value, column) =>
          !known.has(column) && value !== '' ? [`${rows[0]![column]}: ${value}`] : []
        )
        .join('\n')
      sources.push({
        row: rowNumber,
        rawNotes: row.extra,
        extraNotes: sourceNotes(row, extraNotes)
      })
    }
  })
  return { items, itemRows, skipped, sources }
}

function rowFor(item: VaultItem): Record<Column, string> {
  const common = { name: item.title, grouping: item.folder ?? '', fav: item.favorite ? '1' : '0' }
  const note = { url: SECURE_NOTE_URL, username: '', password: '', totp: '', ...common }
  switch (item.kind) {
    case 'login':
      // LastPass rows hold one URL. Additional URLs go in no column and are not exported.
      return {
        url: item.urls[0] ?? '',
        username: item.username,
        password: item.password,
        totp: item.totpSecret ?? '',
        extra: item.notes ?? '',
        ...common
      }
    case 'card':
      return { ...note, extra: cardToNote(item) }
    case 'identity':
      return { ...note, extra: identityToNote(item) }
    case 'authenticator':
      return {
        url: item.urls[0] ?? '',
        username: item.account,
        password: '',
        totp: item.totpSecret,
        extra: '',
        ...common
      }
    case 'key':
      return { ...note, username: item.username, password: item.secret, extra: item.notes ?? '' }
    default:
      return { ...note, extra: item.body }
  }
}

/** Serialize items as a LastPass-compatible CSV (importable by LastPass, Bitwarden, 1Password). */
export function serializeLastPassCsv(items: readonly VaultItem[]): string {
  const rows = items.map((item) => {
    const r = rowFor(item)
    return LASTPASS_HEADER.map((c) => r[c])
  })
  return serializeCsv([[...LASTPASS_HEADER], ...rows])
}

/** Wrap imported items as `create` frames, one per item. */
export function toCreateRequests(
  items: readonly VaultItem[],
  newId: () => string = () => crypto.randomUUID()
): VaultRequest[] {
  return items.map((item) => ({ id: newId(), type: 'create', item }))
}
