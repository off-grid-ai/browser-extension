// Synthetic Pro import behavior. Storage stays in the stub vault.
import type {
  ImportResponse,
  ImportSkipReason,
  VaultItem,
  VaultRequest,
  VaultResponse
} from '../../../src/shared/vault/types'
import { MAX_ARRAY_LENGTH } from '../../../src/shared/vault/validate'
import { parseLastPassCsv } from '../vault/csv'
import type { StubEntry } from './stub-vault-data'

interface ImportDeps {
  readonly entries: readonly StubEntry[]
  readonly newId: () => string
  readonly now: () => number
  readonly write: (entries: readonly StubEntry[]) => Promise<void>
}

/** Desktop's duplicate tuple ignores folder, extras, URL paths, case and default ports. */
function importKey(item: VaultItem): string {
  const raw = (item.kind === 'login' ? (item.urls[0] ?? '') : '').trim()
  let origin = raw
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`)
    if (url.origin !== 'null') {
      origin = url.origin
    }
  } catch {
    // Non-URL values remain distinct.
  }
  return JSON.stringify([
    item.title,
    item.kind === 'login' ? item.username : '',
    origin,
    item.kind === 'login' ? item.password : '',
    item.kind === 'note' ? item.body : ''
  ])
}

function desktopItem(
  item: VaultItem,
  source?: { rawNotes: string; extraNotes: string }
): VaultItem {
  const extras: string[] = []
  if (item.favorite) {
    extras.push('Favorite: yes')
  }
  if (source?.extraNotes) {
    extras.push(source.extraNotes)
  }
  let notes = ''
  let base: VaultItem
  // The stub represents a named group with item.folder, shared by entries in that group.
  const common = { title: item.title, ...(item.folder ? { folder: item.folder } : {}) }
  if (item.kind === 'login') {
    if (item.totpSecret) {
      extras.push(`TOTP secret: ${item.totpSecret}`)
    }
    if (item.urls.length > 1) {
      extras.push(`Other URLs:\n${item.urls.slice(1).join('\n')}`)
    }
    notes = item.notes ?? ''
    base = {
      ...common,
      kind: 'login',
      username: item.username,
      password: item.password,
      urls: item.urls[0] ? [item.urls[0]] : []
    }
  } else if (item.kind === 'note') {
    notes = item.body
    base = { ...common, kind: 'note', body: '' }
  } else {
    const rawNotes =
      source?.rawNotes ??
      Object.entries(item)
        .filter(([key]) => !['kind', 'title', 'folder', 'favorite'].includes(key))
        .map(([key, value]) => `${key}: ${value}`)
        .join('\n')
    extras.push(`Imported ${item.kind}:\n${rawNotes}`)
    base = { ...common, kind: 'login', username: '', password: '', urls: [] }
  }
  if (extras.length) {
    notes = [notes, `[LastPass import]\n${extras.join('\n')}`].filter(Boolean).join('\n\n')
  }
  return base.kind === 'note' ? { ...base, body: notes } : { ...base, notes }
}

export async function importCsv(
  request: Extract<VaultRequest, { type: 'importCsv' }>,
  deps: ImportDeps
): Promise<VaultResponse> {
  const parsed = parseLastPassCsv(request.text)
  if (parsed.error) {
    return { id: request.id, type: 'error', message: 'The CSV could not be read.' }
  }
  const keys = new Set(
    deps.entries
      .filter((entry) => entry.item.kind === 'login' || entry.item.kind === 'note')
      .map((entry) => importKey(entry.item))
  )
  const next: StubEntry[] = []
  const skippedRows = [...parsed.skipped]
  for (const [index, item] of parsed.items.entries()) {
    const row = parsed.itemRows[index]!
    if (item.kind === 'login' && !item.username && !item.password) {
      skippedRows.push({ row, reason: 'missing_credentials' })
      continue
    }
    const imported = desktopItem(item, parsed.sources?.[index])
    const key = importKey(imported)
    if (keys.has(key)) {
      skippedRows.push({ row, reason: 'duplicate' })
      continue
    }
    keys.add(key)
    next.push({ uuid: deps.newId(), updatedAt: deps.now(), item: imported })
  }
  let saved = 0
  let failed = 0
  try {
    if (next.length) {
      await deps.write([...deps.entries, ...next])
    }
    saved = next.length
  } catch {
    failed = next.length
  }
  const skipReasons: Partial<Record<ImportSkipReason, number>> = {}
  for (const skipped of skippedRows) {
    skipReasons[skipped.reason] = (skipReasons[skipped.reason] ?? 0) + 1
  }
  const result: ImportResponse = {
    id: request.id,
    type: 'imported',
    saved,
    skipped: skippedRows.length,
    failed,
    ...(skippedRows.length > 0
      ? {
          ...(skippedRows.length <= MAX_ARRAY_LENGTH
            ? { skippedRows: skippedRows.sort((a, b) => a.row - b.row) }
            : {}),
          skipReasons
        }
      : {})
  }
  return result
}
