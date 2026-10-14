import { describe, expect, it } from 'vitest'
import type { LinkState } from '../shared/desktop/link'
import { panelGate, panelView, type PanelGate, type PanelView } from './panel-gate'

const pro: LinkState = {
  mode: 'sync',
  definitive: true,
  paired: true,
  deviceName: 'Test browser',
  desktopName: 'Test desktop',
  features: { pro: true, chats: true, tools: true, connectors: true, vault: true }
}
const uncertain: LinkState = { ...pro, definitive: false, paired: false }
const unavailable: LinkState = {
  mode: 'unavailable',
  definitive: false,
  paired: false,
  deviceName: pro.deviceName,
  desktopName: pro.desktopName
}

describe('panel gate', () => {
  it('opens offline when the first probe cannot reach Desktop', () => {
    expect(panelGate('pending', unavailable)).toBe('offline')
    expect(panelView(panelGate('pending', unavailable))).toBe('offline')
  })

  it.each<PanelGate>(['offline', 'chat', 'setup'])(
    'keeps %s when Desktop is unavailable',
    (gate) => {
      expect(panelGate(gate, unavailable)).toBe(gate)
      expect(panelGate(gate, null)).toBe(gate)
    }
  )

  it('leaves offline on a definitive Desktop answer', () => {
    expect(panelGate('offline', pro)).toBe('chat')
    expect(panelGate('offline', { ...pro, paired: false })).toBe('setup')
  })

  it('keeps pending when the bridge answers but its state is uncertain', () => {
    expect(panelGate('pending', uncertain)).toBe('pending')
  })

  it.each<[PanelGate, PanelView]>([
    ['pending', 'shell'],
    ['setup', 'setup'],
    ['chat', 'chat'],
    ['offline', 'offline']
  ])('renders %s as %s', (gate, expected) => {
    expect(panelView(gate)).toBe(expected)
  })

  it('keeps the pending shell after an uncertain state poll', () => {
    const gate: PanelGate = 'pending'
    expect(panelView(gate)).toBe('shell')
    expect(panelView(panelGate(gate, uncertain))).toBe('shell')
  })

  it('keeps chat mounted after failed polls', () => {
    let gate = panelGate('pending', pro)
    expect(panelView(gate)).toBe('chat')
    for (const result of [null, uncertain]) {
      gate = panelGate(gate, result)
      expect(panelView(gate)).toBe('chat')
    }
  })

  it.each(['unpaired', 'free'])(
    'keeps chat through uncertain polls and replaces it only on a definitive %s answer',
    (kind) => {
      const setup =
        kind === 'unpaired'
          ? { ...pro, paired: false }
          : { ...pro, features: { ...pro.features!, pro: false } }
      let gate: PanelGate = 'pending'
      const views = [null, uncertain, pro, null, uncertain, pro, setup, null, pro].map((result) => {
        gate = panelGate(gate, result)
        return panelView(gate)
      })
      expect(views).toEqual([
        'shell',
        'shell',
        'chat',
        'chat',
        'chat',
        'chat',
        'setup',
        'setup',
        'chat'
      ])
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
    expect(panelGate(previous, uncertain)).toBe(previous)
  })

  it('opens setup when a paired desktop cannot confirm its features', () => {
    const { features: _features, ...unknown } = pro
    expect(panelGate('pending', unknown)).toBe('setup')
    expect(panelGate('chat', unknown)).toBe('setup')
  })

  it('recovers after failures before and after a definitive answer', () => {
    const results = [
      null,
      uncertain,
      pro,
      null,
      uncertain,
      { ...pro, paired: false },
      uncertain,
      pro
    ]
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
