// An in-memory OGAD vault speaking src/shared/vault/protocol.ts, every request type.
//
// Behaves the way the desktop is specified to (docs/VAULT_AUTOFILL.md §4): the request is
// validated with the protocol's own parseRequest first, `match` returns no secrets, `reveal`
// and `generateTotp` re-check the page origin against the entry's URLs, a locked or unpaired
// vault answers `denied`. The one thing it does not do is ask a human: where OGAD would show
// an approval prompt, the stub approves. Every answer passes parseResponse.

import { isFillableUrl, isSameSite, parseOrigin } from '../../../src/shared/autofill/origin'
import {
  ENTRY_KINDS,
  parseRequest,
  type KnownDeniedReason,
  type VaultItem,
  type VaultRequest,
  type VaultResponse
} from '../../../src/shared/vault/protocol'
import type { RandomSource } from '../vault/random'
import { previewTotp } from '../vault/totp'
import { createSerialQueue } from './kv'
import type { KeyValueStore } from '../../../src/shared/desktop/link'
import { importCsv } from './stub-vault-import'
import { auditLogins } from './stub-vault-audit'
import {
  filterEntries,
  isLoginEntry,
  loadVault,
  saveVault,
  toMatch,
  toSummary,
  type LoginEntry,
  type StubEntry,
  type StubVaultData
} from './stub-vault-data'

/** The pairing half the vault needs. The link owns pairing; the vault only asks. */
export interface StubPairing {
  isPaired(): Promise<boolean>
  /** Issue a fresh pairing code (and, in the stub, approve it). */
  pair(): Promise<string>
}

export interface StubVaultDeps {
  readonly store: KeyValueStore
  readonly now: () => number
  readonly newId: () => string
  readonly rng: RandomSource
  readonly pairing: StubPairing
}

export type VaultHandler = (request: VaultRequest) => Promise<VaultResponse>

/** Generic on purpose: an error message never carries a secret or a stored value. */
export const STUB_VAULT_FAILURE = 'The demo vault could not complete the request.'
export const MALFORMED_REQUEST = 'Malformed vault request.'
export const BAD_TOTP_SECRET = 'The stored one-time code secret is not valid.'

type Req<T extends VaultRequest['type']> = Extract<VaultRequest, { type: T }>

interface Ctx {
  readonly deps: StubVaultDeps
  readonly data: StubVaultData
}

const denied = (id: string, reason: KnownDeniedReason): VaultResponse => ({
  id,
  type: 'denied',
  reason
})

function findEntry(data: StubVaultData, uuid: string): StubEntry | undefined {
  return data.entries.find((e) => e.uuid === uuid)
}

function findLogin(data: StubVaultData, uuid: string): LoginEntry | undefined {
  const e = findEntry(data, uuid)
  return e !== undefined && isLoginEntry(e) ? e : undefined
}

async function write(ctx: Ctx, entries: readonly StubEntry[]): Promise<void> {
  await saveVault(ctx.deps.store, { ...ctx.data, entries })
}

/** Synthetic Desktop matching only; production matching is owned by Desktop. */
function loginRank(origin: string, urls: readonly string[]): number | null {
  if (!isFillableUrl(origin)) {
    return null
  }
  let rank: number | null = null
  for (const raw of urls) {
    const trimmed = raw.trim()
    if (!trimmed) {
      continue
    }
    const url = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
    if (parseOrigin(origin)?.origin === parseOrigin(url)?.origin) {
      return 0
    }
    if (isSameSite(origin, url)) {
      rank = 1
    }
  }
  return rank
}

/** A login the page origin may use, or the denial explaining why not. */
function loginForOrigin(
  ctx: Ctx,
  req: { readonly id: string; readonly uuid: string; readonly origin: string }
): LoginEntry | VaultResponse {
  const e = findLogin(ctx.data, req.uuid)
  if (e === undefined) {
    return denied(req.id, 'not_found')
  }
  return loginRank(req.origin, e.item.urls) === null ? denied(req.id, 'origin_mismatch') : e
}

function isResponse(v: LoginEntry | VaultResponse): v is VaultResponse {
  return 'type' in v
}

async function reveal(req: Req<'reveal'>, ctx: Ctx): Promise<VaultResponse> {
  const e = loginForOrigin(ctx, req)
  if (isResponse(e)) {
    return e
  }
  const code =
    e.item.totpSecret === undefined ? null : await previewTotp(e.item.totpSecret, ctx.deps.now())
  return {
    id: req.id,
    type: 'credential',
    username: e.item.username,
    password: e.item.password,
    ...(code === null ? {} : { totp: code.code })
  }
}

async function generateTotp(req: Req<'generateTotp'>, ctx: Ctx): Promise<VaultResponse> {
  const e = loginForOrigin(ctx, req)
  if (isResponse(e)) {
    return e
  }
  if (e.item.totpSecret === undefined) {
    return denied(req.id, 'not_found')
  }
  const code = await previewTotp(e.item.totpSecret, ctx.deps.now())
  return code === null
    ? { id: req.id, type: 'error', message: BAD_TOTP_SECRET }
    : { id: req.id, type: 'totp', code: code.code, expiresAt: code.expiresAt }
}

async function create(req: Req<'create'>, ctx: Ctx): Promise<VaultResponse> {
  const uuid = ctx.deps.newId()
  await write(ctx, [...ctx.data.entries, { uuid, updatedAt: ctx.deps.now(), item: req.item }])
  return { id: req.id, type: 'saved', uuid }
}

async function replaceItem(ctx: Ctx, target: StubEntry, item: VaultItem): Promise<void> {
  const next = { uuid: target.uuid, updatedAt: ctx.deps.now(), item }
  await write(
    ctx,
    ctx.data.entries.map((e) => (e.uuid === target.uuid ? next : e))
  )
}

async function update(req: Req<'update'>, ctx: Ctx): Promise<VaultResponse> {
  const e = findEntry(ctx.data, req.uuid)
  if (e === undefined) {
    return denied(req.id, 'not_found')
  }
  await replaceItem(ctx, e, req.item)
  return { id: req.id, type: 'saved', uuid: e.uuid }
}

async function remove(req: Req<'delete'>, ctx: Ctx): Promise<VaultResponse> {
  if (findEntry(ctx.data, req.uuid) === undefined) {
    return denied(req.id, 'not_found')
  }
  await write(
    ctx,
    ctx.data.entries.filter((e) => e.uuid !== req.uuid)
  )
  return { id: req.id, type: 'deleted' }
}

const savedLogin = (req: Req<'saveLogin' | 'loginStatus'>, ctx: Ctx) =>
  ctx.data.entries
    .filter(isLoginEntry)
    .find((e) => e.item.username === req.username && loginRank(req.origin, e.item.urls) === 0)

/** As Desktop: a submitted login is new, changed, or already saved. */
async function loginStatus(req: Req<'loginStatus'>, ctx: Ctx): Promise<VaultResponse> {
  const existing = savedLogin(req, ctx)
  const status = !existing ? 'new' : existing.item.password === req.password ? 'saved' : 'changed'
  return { id: req.id, type: 'loginStatus', status }
}

/** Update the login saved for this exact origin and username, or create one. */
async function saveLogin(req: Req<'saveLogin'>, ctx: Ctx): Promise<VaultResponse> {
  const existing = savedLogin(req, ctx)
  if (existing !== undefined) {
    await replaceItem(ctx, existing, { ...existing.item, password: req.password })
    return { id: req.id, type: 'saved', uuid: existing.uuid }
  }
  return create(
    {
      id: req.id,
      type: 'create',
      item: {
        kind: 'login',
        title: new URL(req.origin).hostname,
        urls: [req.origin],
        username: req.username,
        password: req.password
      }
    },
    ctx
  )
}

type CardReq = Req<'saveCard' | 'cardStatus'>
const digits = (text: string): string => text.replace(/\D/g, '')

/** "12/29" as Desktop reads it. The real rules are its own (@offgrid/sync vault-cards.ts). */
function expiryOf(req: CardReq): { expMonth: number; expYear: number } | null {
  const m = /^(\d{1,2})\s*\/\s*(\d{2}|\d{4})$/.exec(req.expiry.trim())
  return m ? { expMonth: Number(m[1]), expYear: 2000 + (Number(m[2]) % 100) } : null
}

const savedCard = (req: CardReq, ctx: Ctx) =>
  ctx.data.entries.find((e) => e.item.kind === 'card' && e.item.number === digits(req.number))

/** As Desktop: a submitted card is new, changed, or already saved. */
function cardStatus(req: Req<'cardStatus'>, ctx: Ctx): VaultResponse {
  const held = savedCard(req, ctx)?.item
  const expiry = expiryOf(req)
  const same =
    held?.kind === 'card' &&
    (!expiry || (expiry.expMonth === held.expMonth && expiry.expYear === held.expYear))
  return { id: req.id, type: 'loginStatus', status: !held ? 'new' : same ? 'saved' : 'changed' }
}

async function saveCard(req: Req<'saveCard'>, ctx: Ctx): Promise<VaultResponse> {
  const expiry = expiryOf(req)
  if (expiry === null) {
    return denied(req.id, 'invalid_card')
  }
  const held = savedCard(req, ctx)
  if (held?.item.kind === 'card') {
    await replaceItem(ctx, held, { ...held.item, ...expiry })
    return { id: req.id, type: 'saved', uuid: held.uuid }
  }
  const number = digits(req.number)
  const item: VaultItem = {
    kind: 'card',
    title: `Card •••• ${number.slice(-4)}`,
    cardholder: req.cardholder,
    number,
    ...expiry,
    cvv: req.cvv
  }
  return create({ id: req.id, type: 'create', item }, ctx)
}

function lookup(req: Req<'match' | 'list' | 'get' | 'audit'>, ctx: Ctx): VaultResponse {
  const { entries } = ctx.data
  switch (req.type) {
    case 'match': {
      const logins = entries.filter(isLoginEntry).map((e) => ({ urls: e.item.urls, login: e }))
      const ranked = logins
        .map((entry) => ({ entry, rank: loginRank(req.origin, entry.urls) }))
        .filter((r): r is typeof r & { rank: number } => r.rank !== null)
        .sort((a, b) => a.rank - b.rank)
      return { id: req.id, type: 'matches', entries: ranked.map((r) => toMatch(r.entry.login)) }
    }
    case 'list':
      return { id: req.id, type: 'items', entries: filterEntries(entries, req).map(toSummary) }
    case 'get': {
      const e = findEntry(ctx.data, req.uuid)
      return e === undefined
        ? denied(req.id, 'not_found')
        : { id: req.id, type: 'item', uuid: e.uuid, item: e.item }
    }
    default:
      return {
        id: req.id,
        type: 'audit',
        ...auditLogins(entries.filter(isLoginEntry), ctx.deps.now())
      }
  }
}

/** Requests that need an unlocked vault. Lock state is handled before this is reached. */
function unlocked(req: VaultRequest, ctx: Ctx): Promise<VaultResponse> {
  switch (req.type) {
    case 'importCsv':
      return importCsv(req, {
        entries: ctx.data.entries,
        newId: ctx.deps.newId,
        now: ctx.deps.now,
        write: (entries) => write(ctx, entries)
      })
    case 'exportCsv':
      return Promise.resolve(denied(req.id, 'export_in_desktop'))
    case 'reveal':
      return reveal(req, ctx)
    case 'generateTotp':
      return generateTotp(req, ctx)
    case 'create':
      return create(req, ctx)
    case 'update':
      return update(req, ctx)
    case 'delete':
      return remove(req, ctx)
    case 'saveLogin':
      return saveLogin(req, ctx)
    case 'loginStatus':
      return loginStatus(req, ctx)
    case 'cardStatus':
      return Promise.resolve(cardStatus(req, ctx))
    case 'saveCard':
      return saveCard(req, ctx)
    case 'share':
      // The desktop opens Share on its own screen; no secret comes back.
      return Promise.resolve(
        findEntry(ctx.data, req.uuid)
          ? { id: req.id, type: 'shareShown', uuid: req.uuid }
          : denied(req.id, 'not_found')
      )
    case 'match':
    case 'list':
    case 'get':
    case 'audit':
      return Promise.resolve(lookup(req, ctx))
    default:
      return Promise.resolve({ id: req.id, type: 'error', message: MALFORMED_REQUEST })
  }
}

const STATUS_REQUESTS = new Set<VaultRequest['type']>(['hello', 'status', 'lock', 'requestUnlock'])

async function lockState(req: VaultRequest, ctx: Ctx): Promise<VaultResponse> {
  const locked = req.type === 'lock' ? true : req.type === 'requestUnlock' ? false : ctx.data.locked
  if (locked !== ctx.data.locked) {
    await saveVault(ctx.deps.store, { ...ctx.data, locked })
  }
  return { id: req.id, type: 'status', state: locked ? 'locked' : 'unlocked', kinds: ENTRY_KINDS }
}

async function handle(req: VaultRequest, deps: StubVaultDeps): Promise<VaultResponse> {
  if (req.type === 'pairingCode') {
    return { id: req.id, type: 'pairing', code: await deps.pairing.pair() }
  }
  if (!(await deps.pairing.isPaired())) {
    return STATUS_REQUESTS.has(req.type)
      ? { id: req.id, type: 'status', state: 'not_paired' }
      : denied(req.id, 'not_paired')
  }
  const data = await loadVault(deps.store, { now: deps.now(), newId: deps.newId, rng: deps.rng })
  const ctx: Ctx = { deps, data }
  if (STATUS_REQUESTS.has(req.type)) {
    return lockState(req, ctx)
  }
  return data.locked ? denied(req.id, 'locked') : unlocked(req, ctx)
}

function requestId(raw: unknown): string {
  const id = typeof raw === 'object' && raw !== null ? (raw as { id?: unknown }).id : undefined
  return typeof id === 'string' && id !== '' ? id : 'invalid'
}

/** Build the stub vault. Requests are answered one at a time, in order. */
export function createStubVault(deps: StubVaultDeps): VaultHandler {
  const serial = createSerialQueue()
  return (request) => {
    const req = parseRequest(request)
    if (req === null) {
      return Promise.resolve({ id: requestId(request), type: 'error', message: MALFORMED_REQUEST })
    }
    return serial(() =>
      handle(req, deps).catch((): VaultResponse => ({
        id: req.id,
        type: 'error',
        message: STUB_VAULT_FAILURE
      }))
    )
  }
}
