import { describe, expect, it } from 'vitest'
import { envelope } from '../messaging/contracts'
import { TICKET } from './frame-message'
import {
  moveHighlight,
  parsePickerRequest,
  PICKER_COPY,
  PICKER_PATH,
  PICKER_TICKET_TTL_MS,
  PickerTickets,
  searchAccounts
} from './picker'

const TICKET_A = '0f8b6a2e-3c1d-4e5f-9a7b-1c2d3e4f5a6b'

describe('parsePickerRequest', () => {
  it('accepts the list and a fill for a ticket', () => {
    expect(parsePickerRequest(envelope({ type: 'picker.accounts', ticket: TICKET_A }))).toEqual({
      type: 'picker.accounts',
      ticket: TICKET_A
    })
    expect(
      parsePickerRequest(
        envelope({ type: 'picker.fill', ticket: TICKET_A, uuid: 'aB+/=_-1', isTrusted: true })
      )
    ).toEqual({ type: 'picker.fill', ticket: TICKET_A, uuid: 'aB+/=_-1', isTrusted: true })
  })

  it('takes no tab, frame or site from the request', () => {
    expect(
      parsePickerRequest(
        envelope({
          type: 'picker.fill',
          ticket: TICKET_A,
          uuid: 'u1',
          isTrusted: true,
          tabId: 9,
          frameId: 3,
          origin: 'https://evil.test'
        })
      )
    ).toEqual({ type: 'picker.fill', ticket: TICKET_A, uuid: 'u1', isTrusted: true })
  })

  it('refuses a bad ticket, a path-like or missing id, a missing press flag and other sources', () => {
    for (const payload of [
      { type: 'picker.accounts' },
      { type: 'picker.accounts', ticket: 'nope' },
      { type: 'picker.fill', ticket: TICKET_A, uuid: '../etc', isTrusted: true },
      { type: 'picker.fill', ticket: TICKET_A, isTrusted: true },
      { type: 'picker.fill', ticket: TICKET_A, uuid: 'u1' },
      { type: 'inline.fill', ticket: TICKET_A, uuid: 'u1', isTrusted: true }
    ]) {
      expect(parsePickerRequest(envelope(payload))).toBeNull()
    }
    expect(parsePickerRequest({ source: 'page', payload: { type: 'picker.accounts' } })).toBeNull()
    expect(parsePickerRequest(envelope(null))).toBeNull()
    expect(parsePickerRequest(null)).toBeNull()
  })
})

describe('PickerTickets', () => {
  const frame = { tabId: 1, frameId: 0, origin: 'https://shop.test' }
  const tickets = () => new PickerTickets<typeof frame>(() => crypto.randomUUID())

  it('issues a ticket the frame trades for its page frame, in the same tab only', () => {
    const t = tickets()
    const ticket = t.issue(frame, 1000)
    expect(ticket).toMatch(TICKET)
    expect(t.frameFor(ticket, 1, 2000)).toBe(frame)
    expect(t.frameFor(ticket, 2, 2000)).toBeNull()
    expect(t.frameFor(crypto.randomUUID(), 1, 2000)).toBeNull()
  })

  it('keeps one live ticket per tab and frame, and other frames apart', () => {
    const t = tickets()
    const first = t.issue(frame, 1000)
    const sub = t.issue({ tabId: 1, frameId: 7, origin: 'https://login.shop.test' }, 1000)
    const second = t.issue(frame, 1500)
    expect(t.frameFor(first, 1, 2000)).toBeNull()
    expect(t.frameFor(second, 1, 2000)).toBe(frame)
    expect(t.frameFor(sub, 1, 2000)?.frameId).toBe(7)
  })

  it('forgets a ticket after five minutes', () => {
    const t = tickets()
    const ticket = t.issue(frame, 1000)
    expect(t.frameFor(ticket, 1, 1000 + PICKER_TICKET_TTL_MS)).toBe(frame)
    expect(t.frameFor(ticket, 1, 1001 + PICKER_TICKET_TTL_MS)).toBeNull()
    // A stale ticket from another frame is swept when a new one is issued.
    const old = t.issue({ ...frame, tabId: 2 }, 0)
    t.issue({ ...frame, tabId: 3 }, PICKER_TICKET_TTL_MS + 1)
    expect(t.frameFor(old, 2, 0)).toBeNull()
  })
})

describe('searchAccounts', () => {
  const accounts = [
    { uuid: '1', title: 'Google', username: 'mac@boringmarketing.test' },
    { uuid: '2', title: 'Google', username: 'mac@allen.test' },
    { uuid: '3', title: 'Shop admin', username: 'ops' }
  ]

  it('matches the site and the username, ignoring case and spaces around', () => {
    expect(searchAccounts(accounts, 'allen').map((a) => a.uuid)).toEqual(['2'])
    expect(searchAccounts(accounts, ' GOOGLE ').map((a) => a.uuid)).toEqual(['1', '2'])
    expect(searchAccounts(accounts, 'admin').map((a) => a.uuid)).toEqual(['3'])
  })

  it('lists everything for an empty box, and nothing for a search nothing matches', () => {
    expect(searchAccounts(accounts, '  ')).toBe(accounts)
    expect(searchAccounts(accounts, 'someone@else.test')).toEqual([])
  })
})

describe('moveHighlight', () => {
  it('moves down and up through the results, wrapping at both ends', () => {
    expect(moveHighlight(-1, 'ArrowDown', 3)).toBe(0)
    expect(moveHighlight(0, 'ArrowDown', 3)).toBe(1)
    expect(moveHighlight(2, 'ArrowDown', 3)).toBe(0)
    expect(moveHighlight(1, 'ArrowUp', 3)).toBe(0)
    expect(moveHighlight(0, 'ArrowUp', 3)).toBe(2)
    expect(moveHighlight(-1, 'ArrowUp', 3)).toBe(2)
  })

  it('has nothing to highlight with no results, and ignores other keys', () => {
    expect(moveHighlight(0, 'ArrowDown', 0)).toBe(-1)
    expect(moveHighlight(0, 'ArrowUp', 0)).toBe(-1)
    expect(moveHighlight(1, 'a', 3)).toBeNull()
    expect(moveHighlight(1, 'Enter', 0)).toBeNull()
  })
})

describe('PICKER_COPY', () => {
  it('puts the count in the search placeholder', () => {
    expect(PICKER_COPY.login.placeholder(14)).toBe('Search 14 logins')
    expect(PICKER_COPY.login.placeholder(1)).toBe('Search 1 login')
    expect(PICKER_COPY.card.placeholder(3)).toBe('Search 3 cards')
    expect(PICKER_COPY.card.placeholder(1)).toBe('Search 1 card')
  })

  it('is the page the build emits', async () => {
    const { existsSync } = await import('node:fs')
    expect(existsSync(new URL(`../../../${PICKER_PATH}`, import.meta.url))).toBe(true)
  })
})
