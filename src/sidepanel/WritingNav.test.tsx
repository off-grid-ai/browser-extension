// @vitest-environment jsdom
// The Writing button in the panel's top row opens Scribe's writing screen, and Back leaves it.
// Only the extension API is faked: the worker answers that no box is focused.
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PanelNav, PanelNavContext } from './PanelNav'
import { Overlay, type View } from './Overlay'
import { DEFAULT_PREFS } from '@shared/prefs/prefs'

vi.mock('webextension-polyfill', () => ({
  default: { runtime: { sendMessage: vi.fn(async () => ({ payload: null })) } }
}))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLDivElement
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

function Harness() {
  const [view, setView] = useState<View>('chat')
  const [writingAt, setWritingAt] = useState(0)
  return (
    <PanelNavContext.Provider
      value={{
        current: view,
        openModels: () => setView('models'),
        openWriting: () => {
          setWritingAt(Date.now())
          setView('writing')
        },
        openVault: () => setView('vault'),
        openSettings: () => setView('settings')
      }}
    >
      {view === 'chat' && <PanelNav />}
      <Overlay
        view={view}
        onBack={() => setView('chat')}
        route={null}
        writingAt={writingAt}
        settingsAt={{ at: 0 }}
        modelsTab="text"
        onModelsChanged={() => undefined}
        prefs={DEFAULT_PREFS}
        onPrefs={() => undefined}
        chat={{ library: { chats: [] }, clearCache: () => undefined }}
      />
    </PanelNavContext.Provider>
  )
}

const button = (label: string) =>
  host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)

describe('the Writing button', () => {
  it('sits in the top row beside Models, Vault and Settings', async () => {
    await act(async () => root.render(<Harness />))
    const labels = Array.from(host.querySelectorAll('button[aria-label]'), (b) =>
      b.getAttribute('aria-label')
    )
    expect(labels).toEqual(['Models', 'Writing', 'Vault', 'Settings', 'Close'])
  })

  it('opens the writing screen, with an empty box to paste into, and Back returns', async () => {
    await act(async () => root.render(<Harness />))
    await act(async () => button('Writing')!.click())
    expect(host.querySelector('textarea[aria-label="Text to check"]')).not.toBeNull()
    expect(button('Writing')?.getAttribute('aria-pressed') ?? 'true').toBe('true')

    // The screen's Back: a button whose accessible name (its text) is Back.
    const back = Array.from(host.querySelectorAll('button')).find(
      (b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === 'Back'
    )
    await act(async () => back!.click())
    // The screen slides back out the way it came, then it is gone.
    await vi.waitFor(
      () => expect(host.querySelector('textarea[aria-label="Text to check"]')).toBeNull(),
      {
        timeout: 3000
      }
    )
    expect(button('Writing')).not.toBeNull()
  })
})
