// Vault native-messaging protocol: frame validators for both directions.
//
// Extension -> desktop frames are validated too (parseRequest), so the desktop bridge can
// import this one file as its gate and the two sides cannot drift. See types.ts for shapes
// and docs/VAULT_AUTOFILL.md §4 for the rules (match never returns secrets, reveal carries
// the origin and the desktop re-checks it).

import { parseItem, parseKind, parseMatchEntry, parseSummary } from './items'
import {
  VAULT_PROTOCOL_VERSION,
  type ResponseFor,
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
  saveLogin: (o, id) =>
    isOrigin(o.origin) && isString(o.username) && isNonEmptyString(o.password)
      ? { id, type: 'saveLogin', origin: o.origin, username: o.username, password: o.password }
      : null
}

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
  status: (o, id) => {
    const state = VAULT_STATES.find((s) => s === o.state)
    return state === undefined ? null : { id, type: 'status', state }
  },
  matches: (o, id) => {
    const entries = arrayOf(o.entries, parseMatchEntry)
    return entries === null ? null : { id, type: 'matches', entries }
  },
  credential: parseCredential,
  items: (o, id) => {
    const entries = arrayOf(o.entries, parseSummary)
    return entries === null ? null : { id, type: 'items', entries }
  },
  item: (o, id) => {
    const item = parseItem(o.item)
    return item === null || !isNonEmptyString(o.uuid)
      ? null
      : { id, type: 'item', uuid: o.uuid, item }
  },
  saved: (o, id) => (isNonEmptyString(o.uuid) ? { id, type: 'saved', uuid: o.uuid } : null),
  deleted: (_o, id) => ({ id, type: 'deleted' }),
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

// ---- Request/response pairing -------------------------------------------------------------

/** The success response type each request expects. Single source of truth for ResponseMap. */
export const EXPECTED_RESPONSE: Readonly<Record<VaultRequestType, VaultResponseType>> = {
  hello: 'status',
  status: 'status',
  requestUnlock: 'status',
  lock: 'status',
  match: 'matches',
  reveal: 'credential',
  list: 'items',
  get: 'item',
  create: 'saved',
  update: 'saved',
  delete: 'deleted',
  saveLogin: 'saved',
  generateTotp: 'totp',
  audit: 'audit',
  pairingCode: 'pairing'
}

/** True when `res` is a legal answer to a request of type `req`: its success type, or denied/error. */
export function isResponseFor<T extends VaultRequestType>(
  req: T,
  res: VaultResponse
): res is ResponseFor<T> {
  return res.type === 'denied' || res.type === 'error' || res.type === EXPECTED_RESPONSE[req]
}
