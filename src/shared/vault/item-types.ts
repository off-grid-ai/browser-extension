// What the vault keeps, as it crosses to and from the desktop. Validators live in items.ts.

export const ENTRY_KINDS = ['login', 'note', 'card', 'identity', 'authenticator', 'key'] as const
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
  /** Digits only, 0-12 long. Absent from a desktop that does not keep one. */
  readonly pin?: string
  readonly notes?: string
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
  readonly notes?: string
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
  readonly notes?: string
}

/** An API key or token: a name for it and the secret. */
export interface KeyItem extends ItemBase {
  readonly kind: 'key'
  readonly username: string
  readonly secret: string
  readonly notes?: string
}

export type VaultItem = LoginItem | NoteItem | CardItem | IdentityItem | AuthenticatorItem | KeyItem

/** A card as a payment form held it, or as the person corrected it. Text, read by the desktop. */
export interface SubmittedCard {
  readonly number: string
  /** "12/29" or "12/2029"; empty when the form does not show it. */
  readonly expiry: string
  readonly cardholder: string
  readonly cvv: string
}
