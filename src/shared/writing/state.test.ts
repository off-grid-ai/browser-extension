import { describe, expect, it } from 'vitest'
import type { LinkState } from '../desktop/link'
import { scribeStateFor } from './state'

const link = (over: Partial<LinkState>): LinkState => ({
  mode: 'sync',
  definitive: true,
  paired: true,
  deviceName: 'Chrome',
  desktopName: 'Desktop',
  features: { pro: true, chats: true, tools: true, connectors: true, vault: true, writing: true },
  ...over
})

describe('scribeStateFor', () => {
  it('is on when paired and the desktop answers writing (Pro on)', () => {
    expect(scribeStateFor({ off: false, link: link({}), allSites: true })).toEqual({
      state: 'on',
      allSites: true
    })
  })

  it('is pro_required when the desktop does not announce writing', () => {
    const noPro = link({
      features: { pro: false, chats: true, tools: true, connectors: true, vault: true }
    })
    expect(scribeStateFor({ off: false, link: noPro, allSites: false })).toEqual({
      state: 'away',
      reason: 'pro_required'
    })
  })

  it('is offline when the desktop is not running, and not_paired when it never was', () => {
    expect(scribeStateFor({ off: false, link: null, allSites: false })).toEqual({
      state: 'away',
      reason: 'offline'
    })
    expect(
      scribeStateFor({
        off: false,
        link: link({ mode: 'unavailable', definitive: false }),
        allSites: false
      })
    ).toEqual({ state: 'away', reason: 'offline' })
    expect(
      scribeStateFor({
        off: false,
        link: link({ mode: 'unavailable', definitive: true }),
        allSites: false
      })
    ).toEqual({ state: 'away', reason: 'not_paired' })
    expect(scribeStateFor({ off: false, link: link({ paired: false }), allSites: false })).toEqual({
      state: 'away',
      reason: 'not_paired'
    })
  })

  it('is off on a site the person turned it off for, whatever the desktop says', () => {
    expect(scribeStateFor({ off: true, link: link({}), allSites: true })).toEqual({ state: 'off' })
  })
})
