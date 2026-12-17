// A payment card on its way to the vault: read from a form, corrected by the person, sent to the
// desktop. What makes a number a card number, and which saved card it is, the desktop decides
// (@offgrid/sync vault-cards.ts); this only keeps junk off the wire. Pure.

import type { SubmittedCard, VaultResponse } from './types'

export const EMPTY_CARD: SubmittedCard = { number: '', expiry: '', cardholder: '', cvv: '' }

const text = (v: unknown, max: number): string | null =>
  typeof v === 'string' && v.length <= max ? v : null

/** Long enough to be a whole card number, whatever separates its digits. */
export function isWholeNumber(number: string): boolean {
  const digits = number.replace(/\D/g, '').length
  return digits >= 12 && digits <= 19
}

export function parseSubmittedCard(v: unknown): SubmittedCard | null {
  if (typeof v !== 'object' || v === null) {
    return null
  }
  const o = v as Record<string, unknown>
  const number = text(o.number, 40)
  const expiry = text(o.expiry, 20)
  const cardholder = text(o.cardholder, 200)
  const cvv = text(o.cvv, 8)
  return number === null || expiry === null || cardholder === null || cvv === null
    ? null
    : { number, expiry, cardholder, cvv }
}

/** One card from its pieces: card processors often frame each box on its own. */
export function mergeCards(pieces: readonly SubmittedCard[]): SubmittedCard {
  return pieces.reduce(
    (card, piece) => ({
      number: card.number || piece.number,
      expiry: card.expiry || piece.expiry,
      cardholder: card.cardholder || piece.cardholder,
      cvv: card.cvv || piece.cvv
    }),
    EMPTY_CARD
  )
}

/** A desktop that keeps API keys also keeps card PINs and notes, and answers the card requests. */
export const keepsNewerItems = (status: VaultResponse | null): boolean =>
  status?.type === 'status' && Boolean(status.kinds?.includes('key'))
