// Which value goes in which field: a vault item mapped onto detected field roles.
//
// Pure. The fill shell asks this for each DetectedField and writes whatever comes back;
// null means "leave this field alone". Login secrets map only onto login roles, card data
// only onto card roles, so a card number can never land in a username box.

import type { CardItem, IdentityItem, LoginItem, VaultItem } from '../vault/types'
import { CARD_NUMBER } from '../vault/items'
import type { FieldRole } from './field-roles'

/** Extra per-fill values that do not live on the item (a fresh TOTP code from the desktop). */
export interface FillExtras {
  readonly totp?: string
  /** Max length of the target field, used to pick 2- or 4-digit years. -1 = unbounded. */
  readonly maxLength?: number
}

function loginValue(item: LoginItem, role: FieldRole, extras: FillExtras): string | null {
  switch (role) {
    case 'username':
    case 'email':
      return item.username
    case 'password':
    case 'current-password':
      return item.password
    case 'one-time-code':
      return extras.totp ?? null
    default:
      return null
  }
}

const pad2 = (n: number): string => String(n).padStart(2, '0')

function yearValue(year: number, maxLength: number | undefined): string {
  return maxLength !== undefined && maxLength > 0 && maxLength < 4 ? pad2(year % 100) : String(year)
}

function cardValue(item: CardItem, role: FieldRole, extras: FillExtras): string | null {
  switch (role) {
    case 'cc-name':
    case 'name':
      return item.cardholder
    case 'cc-number':
      return CARD_NUMBER.test(item.number) ? item.number : null
    case 'cc-exp': {
      const long = extras.maxLength === undefined || extras.maxLength < 0 || extras.maxLength >= 7
      return `${pad2(item.expMonth)}/${long ? item.expYear : pad2(item.expYear % 100)}`
    }
    case 'cc-exp-month':
      return pad2(item.expMonth)
    case 'cc-exp-year':
      return yearValue(item.expYear, extras.maxLength)
    case 'cc-csc':
      return item.cvv === '' ? null : item.cvv
    case 'cc-type':
      return item.brand ?? null
    default:
      return null
  }
}

function splitName(full: string): { given: string; family: string } {
  const parts = full.trim().split(/\s+/)
  if (parts.length < 2) {
    return { given: parts[0] ?? '', family: '' }
  }
  return { given: parts.slice(0, -1).join(' '), family: parts[parts.length - 1] ?? '' }
}

const IDENTITY_FIELD: Partial<Record<FieldRole, keyof IdentityItem>> = {
  name: 'fullName',
  email: 'email',
  tel: 'phone',
  'address-line1': 'address1',
  'address-line2': 'address2',
  'address-level2': 'city',
  'address-level1': 'region',
  'postal-code': 'postalCode',
  country: 'country',
  organization: 'company'
}

function identityValue(item: IdentityItem, role: FieldRole): string | null {
  if (role === 'given-name') {
    return splitName(item.fullName).given
  }
  if (role === 'family-name') {
    return splitName(item.fullName).family
  }
  const key = IDENTITY_FIELD[role]
  if (key === undefined) {
    return null
  }
  const v = item[key]
  return typeof v === 'string' && v !== '' ? v : null
}

/** The value to put in a field of `role` for `item`, or null to leave it alone. */
export function valueForRole(
  item: VaultItem,
  role: FieldRole,
  extras: FillExtras = {}
): string | null {
  switch (item.kind) {
    case 'login':
      return loginValue(item, role, extras)
    case 'card':
      return cardValue(item, role, extras)
    case 'identity':
      return identityValue(item, role)
    case 'authenticator':
      // An authenticator account fills only the one-time-code field, with Desktop's code.
      return role === 'one-time-code' ? (extras.totp ?? null) : null
    default:
      return null
  }
}
