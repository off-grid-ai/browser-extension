// @vitest-environment jsdom
// While a check runs, Check reads as busy in its own colour, not faded as if it were off.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WritingScreen } from './WritingScreen'
import { PRIMARY_BUTTON } from '../field'

// The worker holds the review open; everything else answers with nothing.
vi.mock('webextension-polyfill', () => ({
  default: {
    runtime: {
      sendMessage: vi.fn((m: { payload?: { type?: string } }) =>
        m.payload?.type === 'writing.review'
          ? new Promise(() => undefined)
          : Promise.resolve({ payload: null })
      )
    }
  }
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

const check = () =>
  [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Check'))!

async function typeText(text: string) {
  const box = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Text to check"]')!
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
  await act(async () => {
    set.call(box, text)
    box.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

describe('the Check button', () => {
  it('is off only while there is no text', async () => {
    await act(async () => root.render(<WritingScreen route={null} onBack={() => undefined} />))
    expect(check().disabled).toBe(true)
    await typeText('I think teh plan works.')
    expect(check().disabled).toBe(false)
    expect(check().getAttribute('aria-busy')).toBeNull()
  })

  it('shows as busy while checking, and its fade never applies to a running action', async () => {
    await act(async () => root.render(<WritingScreen route={null} onBack={() => undefined} />))
    await typeText('I think teh plan works.')
    await act(async () => check().click())
    expect(check().getAttribute('aria-busy')).toBe('true')
    expect(check().dataset.loading).toBe('')
    // The fade is scoped to a disabled button that is not loading.
    expect(PRIMARY_BUTTON).toContain('[&:disabled:not([data-loading])]:opacity-40')
    expect(PRIMARY_BUTTON).not.toMatch(/(^|\s)disabled:opacity/)
    expect(PRIMARY_BUTTON).not.toContain('shadow')
  })
})
