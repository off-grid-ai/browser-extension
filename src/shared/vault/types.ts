import type { GeneratorSpec } from './generator-options'
export type StrengthScore = 0 | 1 | 2 | 3 | 4

export interface Strength {
  readonly score: StrengthScore
  readonly label: string
  readonly entropyBits: number
}

// Vault protocol types: the frames exchanged with the desktop app over native messaging.
//
// This file IS the protocol spec for the desktop side (docs/VAULT_AUTOFILL.md §4). The
// extension never persists any of these values; they exist in memory only for as long as a
// single request takes. Validators live in protocol.ts and items.ts.

/** Wire protocol version sent in `hello`. Bump on any breaking frame change. */
export const VAULT_PROTOCOL_VERSION = 1

/** Native messaging host name. Must match the host manifest the desktop installs. */
export const NATIVE_HOST_NAME = 'co.getoffgridai.proxy'

export const ENTRY_KINDS = ['login', 'note', 'card', 'identity', 'authenticator'] as const
export type EntryKind = (typeof ENTRY_KINDS)[number]

interface ItemBase {
  readonly title: string
  /** Free-form folder path, e.g. "Work/Email". Absent = no folder. */
  readonly folder?: string
  readonly favorite?: boolean
}

export interface LoginItem extends ItemBase {
  readonly kind: 'login'
  /** Every URL this login belongs to. The desktop matches `match`/`reveal` origins on these. */
  readonly urls: readonly string[]
  readonly username: string
  readonly password: string
  /** Base32 TOTP secret or otpauth:// URI. */
  readonly totpSecret?: string
  readonly notes?: string
}

export interface NoteItem extends ItemBase {
  readonly kind: 'note'
  readonly body: string
}

export interface CardItem extends ItemBase {
  readonly kind: 'card'
  readonly cardholder: string
  /** Digits only, 0-19 long; may contain only the last four digits or be empty when not stored. */
  readonly number: string
  /** 1-12. */
  readonly expMonth: number
  /** Four-digit year. */
  readonly expYear: number
  /** Digits only, 0-4 long (empty when the user did not store it). */
  readonly cvv: string
  readonly brand?: string
}

/** An identity is a person plus a postal address (LastPass "Address" note type). */
export interface IdentityItem extends ItemBase {
  readonly kind: 'identity'
  readonly fullName: string
  readonly email: string
  readonly phone: string
  readonly address1: string
  readonly address2: string
  readonly city: string
  readonly region: string
  readonly postalCode: string
  readonly country: string
  readonly company?: string
}

/** A standalone one-time-code account, like an entry in Google Authenticator. */
export interface AuthenticatorItem extends ItemBase {
  readonly kind: 'authenticator'
  /** The service the code is for, e.g. "GitHub". */
  readonly issuer: string
  /** The account name the service shows, e.g. an email address. */
  readonly account: string
  /** Base32 TOTP secret or otpauth:// URI. */
  readonly totpSecret: string
  /** Sites whose one-time-code fields this account fills. */
  readonly urls: readonly string[]
}

export type VaultItem = LoginItem | NoteItem | CardItem | IdentityItem | AuthenticatorItem

/** A list row. Carries NO secret: `subtitle` is a username, masked card, or email. */
export interface ItemSummary {
  readonly uuid: string
  readonly kind: EntryKind
  readonly title: string
  readonly subtitle: string
  readonly folder?: string
  readonly favorite: boolean
}

/** A `match` row. No password; enough to render a chooser. */
export interface MatchEntry {
  readonly uuid: string
  readonly title: string
  readonly username: string
  readonly kind: EntryKind
}

export type VaultState = 'locked' | 'unlocked' | 'not_initialized' | 'not_paired'

/**
 * Reasons the desktop uses in `denied`. The validator accepts any non-empty string so an
 * older extension survives a newer desktop; these are the ones the UI knows how to word.
 */
export const DENIED_REASONS = [
  'locked',
  'not_paired',
  'user_rejected',
  'origin_mismatch',
  'not_found',
  'unsupported_version',
  'rate_limited',
  'unsupported_kind',
  'pro_required',
  'desktop_unavailable',
  'vault_unavailable',
  'export_in_desktop'
] as const
export type KnownDeniedReason = (typeof DENIED_REASONS)[number]

// ---- Requests (extension -> desktop) ------------------------------------------------------

export type VaultRequest =
  | { readonly id: string; readonly type: 'generatePassword'; readonly spec: GeneratorSpec }
  | { readonly id: string; readonly type: 'strength'; readonly password: string }
  | { readonly id: string; readonly type: 'importCsv'; readonly text: string }
  | { readonly id: string; readonly type: 'exportCsv' }
  | { readonly id: string; readonly type: 'previewTotp'; readonly secret: string }
  | {
      readonly id: string
      readonly type: 'hello'
      readonly version: 1
      readonly extensionId: string
    }
  | { readonly id: string; readonly type: 'status' }
  | { readonly id: string; readonly type: 'requestUnlock' }
  | { readonly id: string; readonly type: 'lock' }
  | { readonly id: string; readonly type: 'match'; readonly origin: string }
  | { readonly id: string; readonly type: 'reveal'; readonly uuid: string; readonly origin: string }
  | {
      readonly id: string
      readonly type: 'list'
      readonly kind?: EntryKind
      readonly query?: string
    }
  | { readonly id: string; readonly type: 'get'; readonly uuid: string }
  | { readonly id: string; readonly type: 'create'; readonly item: VaultItem }
  | {
      readonly id: string
      readonly type: 'update'
      readonly uuid: string
      readonly item: VaultItem
    }
  | { readonly id: string; readonly type: 'delete'; readonly uuid: string }
  /** Share an item: Off Grid AI Desktop opens its Share for it. No secret comes back. */
  | { readonly id: string; readonly type: 'share'; readonly uuid: string }
  | {
      readonly id: string
      readonly type: 'saveLogin'
      readonly origin: string
      readonly username: string
      readonly password: string
    }
  | {
      readonly id: string
      readonly type: 'loginStatus'
      readonly origin: string
      readonly username: string
      readonly password: string
    }
  | {
      readonly id: string
      readonly type: 'generateTotp'
      readonly uuid: string
      readonly origin: string
    }
  | { readonly id: string; readonly type: 'audit' }
  | { readonly id: string; readonly type: 'pairingCode' }

export type VaultRequestType = VaultRequest['type']

// ---- Responses (desktop -> extension) -----------------------------------------------------

export type StatusResponse = {
  readonly id: string
  readonly type: 'status'
  readonly state: VaultState
}
export type MatchesResponse = {
  readonly id: string
  readonly type: 'matches'
  readonly entries: readonly MatchEntry[]
}
export type CredentialResponse = {
  readonly id: string
  readonly type: 'credential'
  readonly username: string
  readonly password: string
  readonly totp?: string
}
export type ItemsResponse = {
  readonly id: string
  readonly type: 'items'
  readonly entries: readonly ItemSummary[]
}
export type ItemResponse = {
  readonly id: string
  readonly type: 'item'
  readonly uuid: string
  readonly item: VaultItem
}
export type SavedResponse = { readonly id: string; readonly type: 'saved'; readonly uuid: string }
/** Desktop's answer for a submitted login: offer to save it only when it is new or changed. */
export type LoginStatusResponse = {
  readonly id: string
  readonly type: 'loginStatus'
  readonly status: 'new' | 'changed' | 'saved'
}
export type DeletedResponse = { readonly id: string; readonly type: 'deleted' }
/** The desktop opened Share for this item, where the link is made. */
export type ShareShownResponse = {
  readonly id: string
  readonly type: 'shareShown'
  readonly uuid: string
}
export type TotpResponse = {
  readonly id: string
  readonly type: 'totp'
  readonly code: string
  /** Epoch milliseconds at which `code` stops being valid. */
  readonly expiresAt: number
}
export type AuditResponse = {
  readonly id: string
  readonly type: 'audit'
  readonly weak: readonly string[]
  /** Groups of uuids sharing one password. Every group has at least two members. */
  readonly reused: readonly (readonly string[])[]
  readonly old: readonly string[]
  /** 0-100. */
  readonly score: number
}
export type PairingResponse = {
  readonly id: string
  readonly type: 'pairing'
  readonly code: string
}
export type DeniedResponse = {
  readonly id: string
  readonly type: 'denied'
  readonly reason: string
}
export type ErrorResponse = {
  readonly id: string
  readonly type: 'error'
  readonly message: string
}

export type PasswordResponse = {
  readonly id: string
  readonly type: 'password'
  readonly password: string
}
export type StrengthResponse = {
  readonly id: string
  readonly type: 'strength'
  readonly value: Strength
}
export type ImportSkipReason =
  'empty_row' | 'invalid_item' | 'malformed_row' | 'missing_credentials' | 'duplicate'

export type ImportResponse = {
  readonly id: string
  readonly type: 'imported'
  readonly saved: number
  readonly skipped: number
  readonly failed: number
  readonly skippedRows?: readonly { readonly row: number; readonly reason: ImportSkipReason }[]
  /** Complete counts, including when row details exceed the wire array limit. */
  readonly skipReasons?: Readonly<Partial<Record<ImportSkipReason, number>>>
}
export type ExportResponse = {
  readonly id: string
  readonly type: 'exported'
  readonly text: string
  readonly count: number
}

export type VaultResponse =
  | PasswordResponse
  | StrengthResponse
  | ImportResponse
  | ExportResponse
  | StatusResponse
  | MatchesResponse
  | CredentialResponse
  | ItemsResponse
  | ItemResponse
  | SavedResponse
  | LoginStatusResponse
  | DeletedResponse
  | ShareShownResponse
  | TotpResponse
  | AuditResponse
  | PairingResponse
  | DeniedResponse
  | ErrorResponse

export type VaultResponseType = VaultResponse['type']

/** The success response each request expects. `denied` and `error` are valid for every one. */
export interface ResponseMap {
  generatePassword: PasswordResponse
  strength: StrengthResponse
  importCsv: ImportResponse
  exportCsv: ExportResponse
  previewTotp: TotpResponse
  hello: StatusResponse
  status: StatusResponse
  requestUnlock: StatusResponse
  lock: StatusResponse
  match: MatchesResponse
  reveal: CredentialResponse
  list: ItemsResponse
  get: ItemResponse
  create: SavedResponse
  update: SavedResponse
  delete: DeletedResponse
  share: ShareShownResponse
  saveLogin: SavedResponse
  loginStatus: LoginStatusResponse
  generateTotp: TotpResponse
  audit: AuditResponse
  pairingCode: PairingResponse
}

export type ResponseFor<T extends VaultRequestType> =
  ResponseMap[T] | DeniedResponse | ErrorResponse
