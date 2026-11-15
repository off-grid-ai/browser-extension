// @vitest-environment jsdom
// Under a secondary screen the chat is kept but inert: no focus, out of the accessibility tree,
// its draft intact. That it is not drawn through the glass is visual, and left to the e2e shots.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { UnderScreen } from './UnderScreen'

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

function render(covered: boolean) {
  act(() =>
    root.render(
      <UnderScreen covered={covered}>
        <textarea aria-label="Message" defaultValue="draft" />
      </UnderScreen>
    )
  )
  const layer = host.firstElementChild as HTMLElement
  return { layer, message: host.querySelector<HTMLTextAreaElement>('[aria-label="Message"]')! }
}

describe('the chat under a screen', () => {
  it('is drawn and usable with no screen over it', () => {
    const { layer } = render(false)
    expect(layer.hasAttribute('inert')).toBe(false)
  })

  it('is kept, with its draft, but neither drawn nor focusable under a screen', () => {
    render(false).message.value = 'kept draft'
    const { layer, message } = render(true)
    expect(layer.hasAttribute('inert')).toBe(true)
    expect(message.value).toBe('kept draft')
  })
})
