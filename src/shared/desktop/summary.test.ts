import { describe, expect, it } from 'vitest'
import { featureRows } from './summary'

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
