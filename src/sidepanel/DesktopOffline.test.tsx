// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DesktopOffline } from './DesktopOffline'

// The browser is the boundary: the real closePanel runs, and Chrome's side panel closes through
// window.close, which the test watches.
vi.mock('webextension-polyfill', async () => ({
  default: (await import('../../integration-tests/fixtures/browser/panel-browser')).panelBrowser
    .browser
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let root: Root
let host: HTMLDivElement

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})

function OfflineExample() {
  const [action, setAction] = useState('Waiting')
  return (
    <>
      <DesktopOffline
        host="100.100.12.42:7878"
        onRetry={() => setAction('Checking Desktop')}
        onSettings={() => setAction('Settings opened')}
      />
      <output>{action}</output>
    </>
  )
}

async function render() {
  await act(async () => root.render(<OfflineExample />))
}

describe('Desktop offline page', () => {
  it('shows the start instruction and the selected Desktop host', async () => {
    await render()
    expect(host.querySelector('h2')?.textContent).toContain('Start Off Grid AI Desktop')
    expect(host.querySelector('[role="status"]')?.textContent).toContain('100.100.12.42:7878')
  })

  it('checks Desktop when Check now is clicked', async () => {
    await render()
    await act(async () =>
      host.querySelector<HTMLButtonElement>('[aria-label="Check now"]')!.click()
    )
    expect(host.querySelector('output')?.textContent).toBe('Checking Desktop')
  })

  it.each(['Settings', 'Change desktop address'])('opens settings from %s', async (label) => {
    await render()
    const button = [...host.querySelectorAll('button')].find(
      (item) => item.getAttribute('aria-label') === label || item.textContent === label
    )!
    await act(async () => button.click())
    expect(host.querySelector('output')?.textContent).toBe('Settings opened')
  })

  it('offers to open Desktop, and to get it for someone who does not have it', async () => {
    const { panelBrowser } = await import('../../integration-tests/fixtures/browser/panel-browser')
    await render()
    const byText = (text: string) =>
      [...host.querySelectorAll('button')].find((item) => item.textContent === text)!
    expect(byText('Open Off Grid AI Desktop')).toBeTruthy()
    const before = panelBrowser.tabs.created.length
    await act(async () => byText('Get Off Grid AI Desktop').click())
    expect(panelBrowser.tabs.created.slice(before)).toEqual([
      { url: 'https://getoffgridai.co/desktop' }
    ])
  })

  it('closes the side panel from Close', async () => {
    const close = vi.spyOn(window, 'close').mockImplementation(() => undefined)
    await render()
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Close"]')!.click())
    expect(close).toHaveBeenCalledOnce()
  })
})
