import { describe, expect, it } from 'vitest'
import { browserTasksHint, featureRows } from './summary'

describe('featureRows', () => {
  it('Free: chats and connectors, vault and tools say Pro', () => {
    const rows = featureRows({
      pro: false,
      chats: true,
      tools: false,
      connectors: true,
      vault: false
    })
    expect(rows.map((r) => [r.label, r.on, r.note])).toEqual([
      ['Chats in the desktop chat list', true, undefined],
      ['Connectors', true, undefined],
      ['Desktop tools', false, 'Off Grid AI Pro'],
      ['Vault', false, 'Off Grid AI Pro']
    ])
  })

  it('Pro without a vault or connectors says what is missing, not Pro', () => {
    const rows = featureRows({
      pro: true,
      chats: false,
      tools: false,
      connectors: false,
      vault: false
    })
    expect(rows.map((r) => r.note)).toEqual([
      'Off in the desktop',
      'None set up',
      'None available',
      'Not set up'
    ])
  })
})

describe('browserTasksHint', () => {
  it('words each state', () => {
    expect(browserTasksHint({ supported: false, granted: false, desktopWants: true })).toMatch(
      /cannot be driven/
    )
    expect(browserTasksHint({ supported: true, granted: false, desktopWants: true })).toMatch(
      /debugging bar/
    )
    expect(browserTasksHint({ supported: true, granted: true, desktopWants: true })).toMatch(
      /^On\./
    )
    expect(browserTasksHint({ supported: true, granted: true, desktopWants: false })).toMatch(
      /Default browser/
    )
  })
})
