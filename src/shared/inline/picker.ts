// The saved-logins picker on a sign-in field, with its own search box. It is an extension page
// framed in the content script's shadow root (src/picker), so the page can neither read the
// usernames it lists nor hear what the person types into its search box. The page's content
// script learns only how many logins there are and a ticket; the frame trades the ticket for
// the list and asks for the fill. The worker keeps which frame the ticket was issued to and
// fills that frame, never one the request names. Pure.

import { msg, t } from '@offgrid/i18n'
import type { VaultGate } from '../vault/gate'
import { MESSAGE_SOURCE } from '../messaging/contracts'
import { UUID, type InlineAccount } from './contracts'
import { TICKET } from './frame-message'

/** The picker page, relative to the extension root. Web-accessible to http(s) pages only. */
export const PICKER_PATH = 'src/picker/index.html'

export const PICKER_TICKET_TTL_MS = 5 * 60_000

export type PickerRequest =
  /** The saved logins this ticket's frame is on the site of. No secrets. */
  | { readonly type: 'picker.accounts'; readonly ticket: string }
  /** Fill one of them into the frame the ticket was issued to. `isTrusted` is the press's. */
  | {
      readonly type: 'picker.fill'
      readonly ticket: string
      readonly uuid: string
      readonly isTrusted: boolean
    }

/** What the list holds: the logins of a site, or every saved card. */
export type PickerKind = 'login' | 'card'

export type PickerAccounts =
  | {
      readonly state: 'ready'
      readonly site: string
      readonly kind: PickerKind
      readonly accounts: readonly InlineAccount[]
    }
  | { readonly state: Exclude<VaultGate, 'unlocked'> }

export function parsePickerRequest(raw: unknown): PickerRequest | null {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }
  const env = raw as { source?: unknown; payload?: unknown }
  const p = env.payload as Record<string, unknown> | null
  if (env.source !== MESSAGE_SOURCE || typeof p !== 'object' || p === null) {
    return null
  }
  const { ticket, uuid, isTrusted } = p
  if (typeof ticket !== 'string' || !TICKET.test(ticket)) {
    return null
  }
  if (p.type === 'picker.accounts') {
    return { type: 'picker.accounts', ticket }
  }
  return p.type === 'picker.fill' &&
    typeof uuid === 'string' &&
    UUID.test(uuid) &&
    typeof isTrusted === 'boolean'
    ? { type: 'picker.fill', ticket, uuid, isTrusted }
    : null
}

interface Issued<T> {
  readonly tabId: number
  readonly slot: string
  readonly at: number
  readonly frame: T
}

/** Which page frame each picker ticket belongs to. One live ticket per tab and frame. */
export class PickerTickets<T extends { readonly tabId: number; readonly frameId: number }> {
  private readonly issued = new Map<string, Issued<T>>()

  constructor(private readonly newTicket: () => string) {}

  issue(frame: T, now: number): string {
    const { tabId } = frame
    const slot = `${tabId}:${frame.frameId}`
    for (const [ticket, i] of this.issued) {
      if (i.slot === slot || now - i.at > PICKER_TICKET_TTL_MS) {
        this.issued.delete(ticket)
      }
    }
    const ticket = this.newTicket()
    this.issued.set(ticket, { tabId, slot, at: now, frame })
    return ticket
  }

  /** The frame for this ticket, asked from a picker in the same tab, while it is fresh. */
  frameFor(ticket: string, tabId: number, now: number): T | null {
    const i = this.issued.get(ticket)
    if (!i || i.tabId !== tabId) {
      return null
    }
    if (now - i.at > PICKER_TICKET_TTL_MS) {
      this.issued.delete(ticket)
      return null
    }
    return i.frame
  }
}

/** The logins whose site or username holds what was typed; all of them for an empty box. */
export function searchAccounts(
  accounts: readonly InlineAccount[],
  query: string
): readonly InlineAccount[] {
  const q = query.trim().toLowerCase()
  return q
    ? accounts.filter(
        (a) => a.title.toLowerCase().includes(q) || a.username.toLowerCase().includes(q)
      )
    : accounts
}

/** Where the highlight goes for a key in the search box, wrapping; null for other keys. */
export function moveHighlight(index: number, key: string, count: number): number | null {
  if (count === 0) {
    return key === 'ArrowDown' || key === 'ArrowUp' ? -1 : null
  }
  switch (key) {
    case 'ArrowDown':
      return (index + 1) % count
    case 'ArrowUp':
      return index <= 0 ? count - 1 : index - 1
    default:
      return null
  }
}

export const PICKER_COPY = {
  close: msg('Close'),
  foot: msg('From your Off Grid AI vault'),
  loading: msg('Loading from your vault'),
  login: {
    label: msg('Search saved logins'),
    noMatch: msg('No saved login matches.'),
    list: msg('Saved logins'),
    placeholder: (count: number) =>
      count === 1 ? t('Search 1 login') : t('Search {0} logins', count)
  },
  card: {
    label: msg('Search saved cards'),
    noMatch: msg('No saved card matches.'),
    list: msg('Saved cards'),
    placeholder: (count: number) =>
      count === 1 ? t('Search 1 card') : t('Search {0} cards', count)
  }
} as const
