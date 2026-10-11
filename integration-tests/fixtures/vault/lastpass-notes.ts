// Synthetic Desktop fixture only. This does not validate the Desktop vault implementation.
// LastPass structured secure notes ("NoteType:Credit Card", "NoteType:Address").
//
// LastPass exports cards and addresses as secure notes (url http://sn) whose `extra` is a
// "Key:Value" line list starting with NoteType. The final `Notes:` key runs to the end of
// the text and may span lines. We map the two types we have item kinds for; anything else,
// or anything that fails validation, stays a plain note so no data is dropped.

import { CARD_NUMBER, CARD_CVV, MAX_EXP_YEAR, MIN_EXP_YEAR } from '../../../src/shared/vault/items'
import type { CardItem, IdentityItem } from '../../../src/shared/vault/types'

export const NOTE_TYPE_CARD = 'Credit Card'
export const NOTE_TYPE_ADDRESS = 'Address'

const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december'
]

/** Parse "Key:Value" lines. Null when the text is not a structured note. */
export function parseNoteFields(extra: string): Map<string, string> | null {
  const lines = extra.split(/\r?\n/)
  if (!lines[0]?.startsWith('NoteType:')) {
    return null
  }
  const fields = new Map<string, string>()
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? ''
    const sep = line.indexOf(':')
    if (sep < 0) {
      continue
    }
    const key = line.slice(0, sep)
    if (key === 'Notes') {
      fields.set(key, [line.slice(sep + 1), ...lines.slice(i + 1)].join('\n'))
      break
    }
    fields.set(key, line.slice(sep + 1))
  }
  return fields
}

/** "January,2027", "01/2027", "1/27", "2027-01". Null when unreadable. */
export function parseExpiry(raw: string): { month: number; year: number } | null {
  const s = raw.trim().toLowerCase()
  const named = /^([a-z]+)\s*(?:,\s*)?(\d{2}|\d{4})$/.exec(s)
  const numeric = /^(\d{1,2})\s*[/-]\s*(\d{2}|\d{4})$/.exec(s)
  const iso = /^(\d{4})-(\d{1,2})$/.exec(s)
  let month = NaN
  let yearText = ''
  if (named) {
    month = MONTHS.indexOf(named[1] ?? '') + 1
    yearText = named[2] ?? ''
  } else if (numeric) {
    month = Number(numeric[1])
    yearText = numeric[2] ?? ''
  } else if (iso) {
    month = Number(iso[2])
    yearText = iso[1] ?? ''
  }
  const year = yearText.length === 2 ? 2000 + Number(yearText) : Number(yearText)
  if (!(month >= 1 && month <= 12) || !(year >= MIN_EXP_YEAR && year <= MAX_EXP_YEAR)) {
    return null
  }
  return { month, year }
}

const get = (f: Map<string, string>, key: string): string => (f.get(key) ?? '').trim()

export function noteToCard(fields: Map<string, string>, title: string): CardItem | null {
  const number = get(fields, 'Number').replace(/[\s-]/g, '')
  const cvv = get(fields, 'Security Code')
  const exp = parseExpiry(get(fields, 'Expiration Date'))
  if (!CARD_NUMBER.test(number) || !CARD_CVV.test(cvv) || exp === null) {
    return null
  }
  const brand = get(fields, 'Type')
  return {
    kind: 'card',
    title,
    cardholder: get(fields, 'Name on Card'),
    number,
    expMonth: exp.month,
    expYear: exp.year,
    cvv,
    ...(brand === '' ? {} : { brand })
  }
}

/** LastPass stores phone as JSON ({"num":"...","ext":"..."}) in newer exports, plain text in older. */
export function parsePhone(raw: string): string {
  if (!raw.startsWith('{')) {
    return raw
  }
  try {
    const v: unknown = JSON.parse(raw)
    const num = (v as { num?: unknown }).num
    return typeof num === 'string' ? num : ''
  } catch {
    return raw
  }
}

export function noteToIdentity(fields: Map<string, string>, title: string): IdentityItem {
  const name = ['First Name', 'Middle Name', 'Last Name'].map((k) => get(fields, k))
  const company = get(fields, 'Company')
  return {
    kind: 'identity',
    title,
    fullName: name.filter((s) => s !== '').join(' '),
    email: get(fields, 'Email Address'),
    phone: parsePhone(get(fields, 'Phone')),
    address1: get(fields, 'Address 1'),
    address2: [get(fields, 'Address 2'), get(fields, 'Address 3')]
      .filter((s) => s !== '')
      .join(', '),
    city: get(fields, 'City / Town'),
    region: get(fields, 'State') || get(fields, 'County'),
    postalCode: get(fields, 'Zip / Postal Code'),
    country: get(fields, 'Country'),
    ...(company === '' ? {} : { company })
  }
}

export function cardToNote(item: CardItem): string {
  const month = MONTHS[item.expMonth - 1] ?? ''
  return [
    `NoteType:${NOTE_TYPE_CARD}`,
    'Language:en-US',
    `Name on Card:${item.cardholder}`,
    `Type:${item.brand ?? ''}`,
    `Number:${item.number}`,
    `Security Code:${item.cvv}`,
    'Start Date:,',
    `Expiration Date:${month.charAt(0).toUpperCase()}${month.slice(1)},${item.expYear}`,
    'Notes:'
  ].join('\n')
}

export function identityToNote(item: IdentityItem): string {
  const parts = item.fullName.trim().split(/\s+/)
  const first = parts.length > 1 ? parts.slice(0, -1).join(' ') : (parts[0] ?? '')
  const last = parts.length > 1 ? (parts[parts.length - 1] ?? '') : ''
  return [
    `NoteType:${NOTE_TYPE_ADDRESS}`,
    'Language:en-US',
    `First Name:${first}`,
    `Last Name:${last}`,
    `Company:${item.company ?? ''}`,
    `Address 1:${item.address1}`,
    `Address 2:${item.address2}`,
    `City / Town:${item.city}`,
    `State:${item.region}`,
    `Zip / Postal Code:${item.postalCode}`,
    `Country:${item.country}`,
    `Email Address:${item.email}`,
    `Phone:${item.phone}`,
    'Notes:'
  ].join('\n')
}
