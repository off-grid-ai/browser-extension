// @vitest-environment jsdom
// While a check runs, Check reads as busy in its own colour, not faded as if it were off; there is
// no review before a check, and a clean one offers Rewrite.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WritingScreen } from './WritingScreen'
import { PRIMARY_BUTTON } from '../field'
import { NO_SIGNALS } from '@shared/writing/signals'

// The device boundary: the worker. It holds the review open unless a test sets its reply, and
// records what the panel asked for.
const worker = vi.hoisted(() => ({
  review: null as unknown,
  asked: [] as string[]
}))
vi.mock('webextension-polyfill', () => ({
  default: {
    runtime: {
      sendMessage: vi.fn((m: { payload?: { type?: string } }) => {
        worker.asked.push(m.payload?.type ?? '')
        if (m.payload?.type === 'writing.review') {
          return worker.review === null
            ? new Promise(() => undefined)
            : Promise.resolve({ payload: worker.review })
        }
        return Promise.resolve({ payload: null })
      })
    }
  }
}))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLDivElement
beforeEach(() => {
  worker.review = null
  worker.asked = []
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

const reviewRegion = () => host.querySelector('[aria-label="Writing review"]')

describe('the review', () => {
  it('is not there before a check, so it never calls unread text clean', async () => {
    await act(async () => root.render(<WritingScreen route={null} onBack={() => undefined} />))
    await typeText('I think the plan works.')
    expect(reviewRegion()).toBeNull()
    await act(async () => check().click())
    expect(reviewRegion()).not.toBeNull()
  })

  it('offers Rewrite when it finds nothing, and Rewrite starts one', async () => {
    worker.review = { ok: true, score: 100, issues: [], signals: NO_SIGNALS }
    await act(async () => root.render(<WritingScreen route={null} onBack={() => undefined} />))
    await typeText('I think the plan works.')
    await act(async () => check().click())
    const rewrite = [...reviewRegion()!.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Rewrite')
    )
    expect(rewrite).toBeDefined()
    await act(async () => rewrite!.click())
    expect(worker.asked).toContain('writing.rewriteStart')
  })
})
