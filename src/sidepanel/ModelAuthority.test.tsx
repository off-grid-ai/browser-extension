// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ModelsScreen } from './ModelsScreen'
import { useGateway, type GatewayInfo } from './useGateway'
import type { TextSettings } from '@shared/bridge/settings'
import type { ModelInventory } from '@shared/gateway/models'
import { UPDATE_DESKTOP } from '@shared/desktop/settings-options'
import { panelBrowser } from '../../integration-tests/fixtures/browser/panel-browser'

// The browser is the boundary: the panel's real rpc asks the worker through it, and
// panelBrowser.worker.answer plays the worker's replies.
vi.mock('webextension-polyfill', async () => ({
  default: (await import('../../integration-tests/fixtures/browser/panel-browser')).panelBrowser
    .browser
}))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let host: HTMLDivElement
let root: Root
beforeEach(() => {
  panelBrowser.reset()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})
const inventory: ModelInventory = {
  catalog: [],
  installed: [],
  active: { text: 'wrong-slot', image: null, voice: null, computer_use: null, transcription: null },
  modelsByTab: {
    text: [
      { id: 'desktop-active', label: 'Desktop active', active: true },
      { id: 'desktop-next', label: 'Desktop next', active: false }
    ]
  }
}

describe('Models screen Desktop authority', () => {
  it('renders Desktop membership and confirms switches by tab active flags', async () => {
    let switched = false
    const changed = vi.fn()
    panelBrowser.worker.answer = (request) => {
      if (request.type === 'models.activate') {
        switched = true
        return { ok: true, value: true }
      }
      if (request.type === 'models.inventory')
        return {
          ok: true,
          value: switched
            ? {
                ...inventory,
                modelsByTab: { text: [{ id: 'desktop-next', label: 'Desktop next', active: true }] }
              }
            : inventory
        }
      return null
    }
    await act(async () => root.render(<ModelsScreen onBack={vi.fn()} onChanged={changed} />))
    const cards = host.querySelectorAll('li[aria-label]')
    expect([...cards].map((card) => card.getAttribute('aria-label'))).toEqual([
      'Desktop active',
      'Desktop next'
    ])
    expect(cards[0]?.textContent).toContain('Active')
    await act(async () => cards[1]?.querySelector('button')?.click())
    expect(
      panelBrowser.worker.requests().filter((request) => request.type === 'models.activate')
    ).toEqual([{ type: 'models.activate', id: 'desktop-next', kind: 'text' }])
    expect(changed).toHaveBeenCalledOnce()
    expect(host.textContent).not.toContain('did not confirm')
  })
  it('shows the current model only, disabled, for an older Desktop', async () => {
    panelBrowser.worker.answer = (request) =>
      request.type === 'models.inventory'
        ? { ok: true, value: { ...inventory, modelsByTab: undefined } }
        : null
    await act(async () => root.render(<ModelsScreen onBack={vi.fn()} onChanged={vi.fn()} />))
    expect(host.querySelectorAll('li[aria-label]')).toHaveLength(1)
    expect(host.textContent).toContain('wrong-slot')
    expect(host.textContent).toContain(UPDATE_DESKTOP)
    expect(
      [...host.querySelectorAll('button')].some((button) => button.textContent === 'Use')
    ).toBe(false)
  })
})

describe('Gateway active-model availability', () => {
  it('uses Desktop identity and refreshes its availability without gateway guesses', async () => {
    let text: TextSettings = {
      activeModelId: 'desktop-active',
      availability: { vision: false, agent: false, reasonIfNot: 'Desktop disabled Agent.' }
    }
    let info!: GatewayInfo
    function Panel() {
      info = useGateway()
      return null
    }
    panelBrowser.worker.answer = (request) => {
      if (request.type === 'models.inventory') return { ok: true, value: inventory }
      if (request.type === 'desktop.settings.get') return text
      if (request.type === 'probe')
        return {
          reachable: true,
          models: [
            { id: 'gateway-first', kind: 'vision', capabilities: ['vision', 'tools'] },
            { id: 'desktop-active', kind: 'unknown' }
          ]
        }
      return null
    }
    await act(async () => root.render(<Panel />))
    expect(info.modelId).toBe('desktop-active')
    expect(info.features).toMatchObject({
      vision: 'no',
      tools: 'no',
      reasonIfNot: 'Desktop disabled Agent.'
    })
    expect(info.models.map((model) => model.id)).toEqual(['desktop-active'])
    expect(panelBrowser.worker.requests().some((request) => request.type === 'tools.probe')).toBe(
      false
    )
    text = { activeModelId: 'new-active', availability: { vision: true, agent: true } }
    await act(async () => info.refresh())
    expect(info.modelId).toBe('new-active')
    expect(info.features).toMatchObject({ vision: 'yes', tools: 'yes' })
  })
  it('uses the saved slot for an older Desktop with vision and Agent disabled', async () => {
    let info!: GatewayInfo
    function Panel() {
      info = useGateway()
      return null
    }
    panelBrowser.worker.answer = (request) => {
      if (request.type === 'models.inventory') return { ok: true, value: inventory }
      if (request.type === 'probe')
        return { reachable: true, models: [{ id: 'first', kind: 'chat' }] }
      return null
    }
    await act(async () => root.render(<Panel />))
    expect(info.modelId).toBe('wrong-slot')
    expect(info.features).toMatchObject({
      chat: true,
      vision: 'no',
      tools: 'no',
      reasonIfNot: UPDATE_DESKTOP
    })
  })
})
