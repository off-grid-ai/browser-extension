// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChatComposer, type ChatComposerProps } from './ChatComposer'
import { NO_FEATURES } from '@shared/features'
import { panelBrowser } from '../../integration-tests/fixtures/browser/panel-browser'

// The browser is the boundary: the composer's real rpc and recorder run against it, and the
// worker is asked for nothing while the controls only render.
vi.mock('webextension-polyfill', async () => ({
  default: (await import('../../integration-tests/fixtures/browser/panel-browser')).panelBrowser
    .browser
}))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let root: Root
let host: HTMLDivElement
const props: ChatComposerProps = {
  busy: false,
  canSend: true,
  features: NO_FEATURES,
  enterToSend: true,
  queue: [],
  onCancel: vi.fn(),
  onStop: vi.fn(),
  onOpenModels: vi.fn(),
  onNotice: vi.fn(),
  submit: vi.fn(async () => true),
  onQueue: vi.fn(),
  onUnqueue: vi.fn(),
  onSendQueuedNow: vi.fn()
}
beforeEach(() => {
  panelBrowser.reset()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  expect(panelBrowser.worker.sent).toEqual([])
})
async function render(features: ChatComposerProps['features']) {
  await act(async () => root.render(<ChatComposer {...props} features={features} />))
}
async function menu() {
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Add"]')!.click())
}

describe('Desktop composer availability', () => {
  it('keeps the screenshot entry and Agent, each saying what it needs', async () => {
    await render({ ...NO_FEATURES, chat: true, reasonIfNot: 'Desktop says no tool model.' })
    await menu()
    const item = (label: string) =>
      [...document.body.querySelectorAll('button')].find((button) =>
        button.textContent?.includes(label)
      )!
    // Never silent, never dead: the entry stays, says why, and its press leads to Models.
    expect(item('Attach screenshot').textContent).toContain('Needs a model that can see pictures.')
    expect(item('Attach screenshot').disabled).toBe(false)
    expect(item('Agent').disabled).toBe(false)
    expect(item('Agent').textContent).toContain('Desktop says no tool model.')
    expect(item('Create image').textContent).toContain('Needs an image model.')
  })
  it('attaches screenshots only for vision and turns Agent on only for agent availability', async () => {
    await render({ ...NO_FEATURES, chat: true, vision: 'yes' })
    await menu()
    expect(document.body.textContent).toContain('Attach screenshot')
    expect(document.body.textContent).not.toContain('Needs a model that can see pictures.')
    await render({ ...NO_FEATURES, chat: true, vision: 'no', tools: 'yes' })
    const agent = [...document.body.querySelectorAll('button')].find((button) =>
      button.textContent?.includes('Agent')
    )!
    expect(agent.disabled).toBe(false)
    expect(agent.textContent).not.toContain('Needs a model that can use tools.')
    expect(document.body.textContent).toContain('Needs a model that can see pictures.')
    await render({ ...NO_FEATURES, chat: true, tools: 'no', reasonIfNot: 'Active model changed.' })
    expect(document.body.textContent).toContain('Active model changed.')
    expect(host.querySelector('[aria-label="Remove Agent"]')).toBeNull()
  })
  it('keeps the mic when there is no speech model, saying what it needs', async () => {
    await render({ ...NO_FEATURES, chat: true })
    expect(
      host.querySelector('[aria-label="Voice input. Needs a transcription model."]')
    ).not.toBeNull()
  })
})
