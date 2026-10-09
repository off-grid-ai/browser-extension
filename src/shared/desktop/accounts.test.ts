import { describe, expect, it } from 'vitest'
import {
  accountMissing,
  accountsAttention,
  accountStatus,
  splitAccounts,
  type DesktopConnector
} from './accounts'

const google: DesktopConnector = {
  id: '3',
  name: 'Google (demo@example.com)',
  url: 'https://gmailmcp.googleapis.com/mcp/v1?offgrid-services=workspace',
  enabled: true,
  liveOnly: true,
  health: 'connected',
  services: ['Gmail', 'Calendar'],
  missing: ['Drive']
}
const notes: DesktopConnector = {
  id: '1',
  name: 'Notes',
  url: 'https://mcp.example.test/notes',
  enabled: true
}

describe('desktop accounts', () => {
  it('separates accounts from plain connectors', () => {
    expect(splitAccounts([notes, google])).toEqual({ accounts: [google], connectors: [notes] })
  })

  it('says what an account reads, or why it cannot', () => {
    expect(accountStatus(google)).toBe('Reads Gmail, Calendar')
    expect(accountStatus({ ...google, services: [] })).toBe('Connected')
    expect(accountStatus({ ...google, health: 'off' })).toBe('Turned off')
    expect(accountStatus({ ...google, health: 'needs-sign-in' })).toBe(
      'Sign in again in Off Grid AI Desktop, Integrations.'
    )
  })

  it('says what was not granted, except while it needs a sign-in', () => {
    expect(accountMissing(google)).toBe('Not granted: Drive')
    expect(accountMissing({ ...google, missing: [] })).toBe('')
    expect(accountMissing({ ...google, health: 'needs-sign-in' })).toBe('')
  })

  it('ignores service names it cannot show', () => {
    expect(accountStatus({ ...google, services: ['Gmail', '', 'x'.repeat(41)] })).toBe(
      'Reads Gmail'
    )
  })

  it('counts accounts that need a new sign-in', () => {
    expect(accountsAttention([google])).toBe('')
    expect(accountsAttention([{ ...google, health: 'needs-sign-in' }])).toBe(
      '1 account needs a new sign-in.'
    )
    expect(
      accountsAttention([
        { ...google, health: 'needs-sign-in' },
        { ...google, id: '4', health: 'needs-sign-in' }
      ])
    ).toBe('2 accounts need a new sign-in.')
  })
})
