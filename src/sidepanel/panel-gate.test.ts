import { describe, expect, it } from 'vitest'
import type { LinkState } from '../shared/desktop/link'
import { panelGate, showsSetup, type PanelGate } from './panel-gate'

const pro: LinkState = {
  mode: 'sync',
  reachable: true,
  paired: true,
  deviceName: 'Test browser',
  desktopName: 'Test desktop',
  features: { pro: true, chats: true, tools: true, connectors: true, vault: true }
}
const offline: LinkState = { ...pro, reachable: false, paired: false }

describe('panel gate', () => {
  it.each<[PanelGate, boolean]>([
    ['pending', false],
    ['chat', false],
    ['setup', true]
  ])('shows setup for %s = %s', (gate, expected) => {
    expect(showsSetup(gate)).toBe(expected)
  })

  it.each(['unpaired', 'free'])(
    'keeps chat through uncertain polls and replaces it only on a definitive %s answer',
    (kind) => {
      const setup =
        kind === 'unpaired'
          ? { ...pro, paired: false }
          : { ...pro, features: { ...pro.features!, pro: false } }
      let gate: PanelGate = 'pending'
      const views = [null, offline, pro, null, offline, pro, setup, null, pro].map((result) => {
        gate = panelGate(gate, result)
        return showsSetup(gate)
      })
      expect(views).toEqual([false, false, false, false, false, false, true, true, false])
    }
  )

  it('starts pending with no answer', () => {
    expect(panelGate('pending', null)).toBe('pending')
  })

  it('opens chat for a paired Pro desktop', () => {
    expect(panelGate('pending', pro)).toBe('chat')
  })

  it('opens setup for a definitive unpaired answer, including after chat', () => {
    const unpaired = { ...pro, paired: false }
    expect(panelGate('pending', unpaired)).toBe('setup')
    expect(panelGate('chat', unpaired)).toBe('setup')
  })

  it('opens setup for a definitive Free answer', () => {
    const free = { ...pro, features: { ...pro.features!, pro: false } }
    expect(panelGate('pending', free)).toBe('setup')
    expect(panelGate('chat', free)).toBe('setup')
  })

  it.each<PanelGate>(['pending', 'chat', 'setup'])('keeps %s on failed polls', (previous) => {
    expect(panelGate(previous, null)).toBe(previous)
    expect(panelGate(previous, offline)).toBe(previous)
  })

  it('opens setup when a paired desktop cannot confirm its features', () => {
    const { features: _features, ...unknown } = pro
    expect(panelGate('pending', unknown)).toBe('setup')
    expect(panelGate('chat', unknown)).toBe('setup')
  })

  it('recovers after failures before and after a definitive answer', () => {
    const results = [null, offline, pro, null, offline, { ...pro, paired: false }, offline, pro]
    const decisions: PanelGate[] = []
    results.reduce<PanelGate>((previous, result) => {
      const next = panelGate(previous, result)
      decisions.push(next)
      return next
    }, 'pending')
    expect(decisions).toEqual([
      'pending',
      'pending',
      'chat',
      'chat',
      'chat',
      'setup',
      'setup',
      'chat'
    ])
  })
})
