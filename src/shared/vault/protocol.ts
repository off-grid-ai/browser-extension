import { parseGeneratorSpec } from './generator-spec'
// Vault native-messaging protocol: frame validators for both directions.
//
// Extension -> desktop frames are validated too (parseRequest), so the desktop bridge can
// import this one file as its gate and the two sides cannot drift. See types.ts for shapes
// and docs/VAULT_AUTOFILL.md §4 for the rules (match never returns secrets, reveal carries
// the origin and the desktop re-checks it).

import { parseSubmittedCard } from './card'
import { knownKindsOf, parseItem, parseKind, parseMatchEntry, parseSummary } from './items'
import {
  VAULT_PROTOCOL_VERSION,
  type ImportSkipReason,
  type VaultRequest,
  type VaultRequestType,
  type VaultResponse,
  type VaultResponseType,
  type VaultState
} from './types'
import {
  arrayOf,
  asObject,
  isInt,
  isNonEmptyString,
  isString,
  nonEmptyStringOrNull,
  opt,
  optionalString,
  type Obj
} from './validate'

export * from './types'

/** Chrome caps host -> extension messages at 1 MB. The desktop must page above this. */
export const MAX_HOST_MESSAGE_BYTES = 1024 * 1024

const IMPORT_SKIP_REASONS: readonly ImportSkipReason[] = [
  'empty_row',
  'invalid_item',
  'malformed_row',
  'missing_credentials',
  'duplicate'
]

function parseImportSkipReasons(value: unknown): Partial<Record<ImportSkipReason, number>> | null {
  const counts = asObject(value)
  if (!counts) {
    return null
  }
  const result: Partial<Record<ImportSkipReason, number>> = {}
  for (const key of Object.keys(counts)) {
    const reason = IMPORT_SKIP_REASONS.find((candidate) => candidate === key)
    const count = counts[key]
    if (!reason || !isInt(count, 0, Number.MAX_SAFE_INTEGER)) {
      return null
    }
    result[reason] = count
  }
  return result
}

const VAULT_STATES: readonly VaultState[] = ['locked', 'unlocked', 'not_initialized', 'not_paired']
const TOTP_CODE = /^\d{6,8}$/
/** Six lowercase words joined by '-', shown in both the desktop window and the panel. */
export const PAIRING_CODE = /^[a-z]+(?:-[a-z]+){5}$/

/**
 * A bare origin: scheme://host[:port], no path. Requiring the canonical form means the
 * desktop compares exactly what the extension matched on, not a re-serialised variant.
 */
export function isOrigin(v: unknown): v is string {
  if (typeof v !== 'string') {
    return false
  }
  try {
    const u = new URL(v)
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.origin === v
  } catch {
    return false
  }
}

// ---- Requests -----------------------------------------------------------------------------

type ReqParser = (o: Obj, id: string) => VaultRequest | null

const bare =
  (type: 'status' | 'requestUnlock' | 'lock' | 'audit' | 'pairingCode'): ReqParser =>
  (_o, id) => ({ id, type })

const REQUEST_PARSERS: Record<VaultRequestType, ReqParser> = {
  generatePassword: (o, id) => {
    const spec = parseGeneratorSpec(o.spec)
    return spec ? { id, type: 'generatePassword', spec } : null
  },
  strength: (o, id) =>
    typeof o.password === 'string' && o.password.length <= 4096
      ? { id, type: 'strength', password: o.password }
      : null,
  importCsv: (o, id) =>
    typeof o.text === 'string' && o.text.length <= 500_000
      ? { id, type: 'importCsv', text: o.text }
      : null,
  exportCsv: (_o, id) => ({ id, type: 'exportCsv' }),
  previewTotp: (o, id) =>
    typeof o.secret === 'string' && o.secret.length <= 4096
      ? { id, type: 'previewTotp', secret: o.secret }
      : null,
  hello: (o, id) =>
    o.version === VAULT_PROTOCOL_VERSION && isNonEmptyString(o.extensionId)
      ? { id, type: 'hello', version: VAULT_PROTOCOL_VERSION, extensionId: o.extensionId }
      : null,
  status: bare('status'),
  requestUnlock: bare('requestUnlock'),
  lock: bare('lock'),
  audit: bare('audit'),
  pairingCode: bare('pairingCode'),
  match: (o, id) => (isOrigin(o.origin) ? { id, type: 'match', origin: o.origin } : null),
  reveal: (o, id) =>
    isNonEmptyString(o.uuid) && isOrigin(o.origin)
      ? { id, type: 'reveal', uuid: o.uuid, origin: o.origin }
      : null,
  generateTotp: (o, id) =>
    isNonEmptyString(o.uuid) && isOrigin(o.origin)
      ? { id, type: 'generateTotp', uuid: o.uuid, origin: o.origin }
      : null,
  list: parseList,
  get: (o, id) => (isNonEmptyString(o.uuid) ? { id, type: 'get', uuid: o.uuid } : null),
  delete: (o, id) => (isNonEmptyString(o.uuid) ? { id, type: 'delete', uuid: o.uuid } : null),
  share: (o, id) => (isNonEmptyString(o.uuid) ? { id, type: 'share', uuid: o.uuid } : null),
  create: (o, id) => {
    const item = parseItem(o.item)
    return item === null ? null : { id, type: 'create', item }
  },
  update: (o, id) => {
    const item = parseItem(o.item)
    return item === null || !isNonEmptyString(o.uuid)
      ? null
      : { id, type: 'update', uuid: o.uuid, item }
  },
  saveLogin: (o, id) => submittedLogin(o, id, 'saveLogin'),
  loginStatus: (o, id) => submittedLogin(o, id, 'loginStatus'),
  saveCard: (o, id) => submittedCard(o, id, 'saveCard'),
  cardStatus: (o, id) => submittedCard(o, id, 'cardStatus')
}

function submittedCard(o: Obj, id: string, type: 'saveCard' | 'cardStatus'): VaultRequest | null {
  const card = parseSubmittedCard(o)
  return card ? { id, type, ...card } : null
}

const submittedLogin = (o: Obj, id: string, type: 'saveLogin' | 'loginStatus') =>
  isOrigin(o.origin) && isString(o.username) && isNonEmptyString(o.password)
    ? ({ id, type, origin: o.origin, username: o.username, password: o.password } as VaultRequest)
    : null

function parseList(o: Obj, id: string): VaultRequest | null {
  const query = optionalString(o, 'query')
  const kind = o.kind === undefined ? undefined : parseKind(o.kind)
  if (query === null || kind === null) {
    return null
  }
  return { id, type: 'list', ...opt('kind', kind), ...opt('query', query) }
}

function header(raw: unknown): { o: Obj; id: string; type: string } | null {
  const o = asObject(raw)
  if (o === null || !isNonEmptyString(o.id) || typeof o.type !== 'string') {
    return null
  }
  return { o, id: o.id, type: o.type }
}

function own<T extends object>(table: T, key: string): key is Extract<keyof T, string> {
  return Object.prototype.hasOwnProperty.call(table, key)
}

/** Validate an extension -> desktop frame. Null for anything malformed or unknown. */
export function parseRequest(raw: unknown): VaultRequest | null {
  const h = header(raw)
  if (h === null || !own(REQUEST_PARSERS, h.type)) {
    return null
  }
  return REQUEST_PARSERS[h.type](h.o, h.id)
}

// ---- Responses ----------------------------------------------------------------------------

type ResParser = (o: Obj, id: string) => VaultResponse | null

const RESPONSE_PARSERS: Record<VaultResponseType, ResParser> = {
  password: (o, id) =>
    typeof o.password === 'string' && o.password.length <= 4096
      ? { id, type: 'password', password: o.password }
      : null,
  strength: (o, id) => {
    const v = asObject(o.value)
    return v &&
      isInt(v.score, 0, 4) &&
      typeof v.label === 'string' &&
      typeof v.entropyBits === 'number' &&
      Number.isFinite(v.entropyBits)
      ? {
          id,
          type: 'strength',
          value: { score: v.score as 0 | 1 | 2 | 3 | 4, label: v.label, entropyBits: v.entropyBits }
        }
      : null
  },
  imported: (o, id) => {
    const skippedRows =
      o.skippedRows === undefined
        ? undefined
        : arrayOf(o.skippedRows, (value) => {
            const row = asObject(value)
            const reason = IMPORT_SKIP_REASONS.find((candidate) => candidate === row?.reason)
            return row && isInt(row.row, 2, Number.MAX_SAFE_INTEGER) && reason
              ? { row: row.row, reason }
              : null
          })
    if (skippedRows === null) {
      return null
    }
    const skipReasons =
      o.skipReasons === undefined ? undefined : parseImportSkipReasons(o.skipReasons)
    if (skipReasons === null) {
      return null
    }
    return isInt(o.saved, 0, Number.MAX_SAFE_INTEGER) &&
      isInt(o.skipped, 0, Number.MAX_SAFE_INTEGER) &&
      isInt(o.failed, 0, Number.MAX_SAFE_INTEGER)
      ? {
          id,
          type: 'imported',
          saved: o.saved,
          skipped: o.skipped,
          failed: o.failed,
          ...opt('skippedRows', skippedRows),
          ...opt('skipReasons', skipReasons)
        }
      : null
  },
  exported: (o, id) =>
    typeof o.text === 'string' && isInt(o.count, 0, 10000)
      ? { id, type: 'exported', text: o.text, count: o.count }
      : null,
  status: (o, id) => {
    const state = VAULT_STATES.find((s) => s === o.state)
    const kinds = o.kinds === undefined ? undefined : arrayOf(o.kinds, nonEmptyStringOrNull)
    return state === undefined || kinds === null
      ? null
      : { id, type: 'status', state, ...opt('kinds', kinds) }
  },
  matches: (o, id) => {
    const entries = knownKindsOf(o.entries, parseMatchEntry)
    return entries === null ? null : { id, type: 'matches', entries }
  },
  credential: parseCredential,
  items: (o, id) => {
    const entries = knownKindsOf(o.entries, parseSummary)
    return entries === null ? null : { id, type: 'items', entries }
  },
  item: (o, id) => {
    const item = parseItem(o.item)
    return item === null || !isNonEmptyString(o.uuid)
      ? null
      : { id, type: 'item', uuid: o.uuid, item }
  },
  saved: (o, id) => (isNonEmptyString(o.uuid) ? { id, type: 'saved', uuid: o.uuid } : null),
  loginStatus: (o, id) =>
    o.status === 'new' || o.status === 'changed' || o.status === 'saved'
      ? { id, type: 'loginStatus', status: o.status }
      : null,
  deleted: (_o, id) => ({ id, type: 'deleted' }),
  shareShown: (o, id) =>
    isNonEmptyString(o.uuid) ? { id, type: 'shareShown', uuid: o.uuid } : null,
  totp: (o, id) =>
    typeof o.code === 'string' &&
    TOTP_CODE.test(o.code) &&
    isInt(o.expiresAt, 1, Number.MAX_SAFE_INTEGER)
      ? { id, type: 'totp', code: o.code, expiresAt: o.expiresAt }
      : null,
  audit: parseAudit,
  pairing: (o, id) =>
    typeof o.code === 'string' && PAIRING_CODE.test(o.code)
      ? { id, type: 'pairing', code: o.code }
      : null,
  denied: (o, id) => (isNonEmptyString(o.reason) ? { id, type: 'denied', reason: o.reason } : null),
  error: (o, id) => (isString(o.message) ? { id, type: 'error', message: o.message } : null)
}

function parseCredential(o: Obj, id: string): VaultResponse | null {
  const totp = optionalString(o, 'totp')
  if (!isString(o.username) || !isString(o.password) || totp === null) {
    return null
  }
  if (totp !== undefined && !TOTP_CODE.test(totp)) {
    return null
  }
  return {
    id,
    type: 'credential',
    username: o.username,
    password: o.password,
    ...opt('totp', totp)
  }
}

function reusedGroup(v: unknown): string[] | null {
  const g = arrayOf(v, nonEmptyStringOrNull)
  return g !== null && g.length >= 2 ? g : null
}

function parseAudit(o: Obj, id: string): VaultResponse | null {
  const weak = arrayOf(o.weak, nonEmptyStringOrNull)
  const old = arrayOf(o.old, nonEmptyStringOrNull)
  const reused = arrayOf(o.reused, reusedGroup)
  if (weak === null || old === null || reused === null || !isInt(o.score, 0, 100)) {
    return null
  }
  return { id, type: 'audit', weak, reused, old, score: o.score }
}

/** Validate a desktop -> extension frame. Null for anything malformed or unknown. */
export function parseResponse(raw: unknown): VaultResponse | null {
  const h = header(raw)
  if (h === null || !own(RESPONSE_PARSERS, h.type)) {
    return null
  }
  return RESPONSE_PARSERS[h.type](h.o, h.id)
}

export { EXPECTED_RESPONSE, isResponseFor } from './pairing'
