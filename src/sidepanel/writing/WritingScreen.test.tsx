// @vitest-environment jsdom
// While a check runs, Check reads as busy and takes no second press; there is no review before a
// check, and a clean one says so once, without a second Rewrite or the mark. Elements are found by
// role and accessible name.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WritingScreen } from './WritingScreen'
import { NO_SIGNALS } from '@shared/writing/signals'
import { SCRIBE_COPY } from '@shared/writing/copy'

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

/** The elements with this role and accessible name (aria-label, else their text). */
function allByRole(scope: Element, role: 'button' | 'img' | 'status', name: string | RegExp) {
  const selector = role === 'button' ? 'button, [role="button"]' : `[role="${role}"]`
  return [...scope.querySelectorAll<HTMLElement>(selector)].filter((el) => {
    const label = el.getAttribute('aria-label') ?? el.textContent?.trim() ?? ''
    return typeof name === 'string' ? label === name : name.test(label)
  })
}

const check = () => allByRole(host, 'button', 'Check')[0] as HTMLButtonElement

async function typeText(text: string) {
  const box = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Text to check"]')!
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
  await act(async () => {
    set.call(box, text)
    box.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

describe('the empty Writing screen', () => {
  it('says what goes in the box, so an empty screen is never blank', async () => {
    await act(async () => root.render(<WritingScreen route={null} onBack={() => undefined} />))
    const box = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Text to check"]')!
    expect(box.placeholder).toBe(SCRIBE_COPY.pasteHere)
  })
})

describe('the Check button', () => {
  it('is off only while there is no text', async () => {
    await act(async () => root.render(<WritingScreen route={null} onBack={() => undefined} />))
    expect(check().disabled).toBe(true)
    await typeText('I think teh plan works.')
    expect(check().disabled).toBe(false)
    expect(check().getAttribute('aria-busy')).toBeNull()
  })

  it('is busy while checking, says so, and a second press asks nothing more', async () => {
    await act(async () => root.render(<WritingScreen route={null} onBack={() => undefined} />))
    await typeText('I think teh plan works.')
    await act(async () => check().click())
    expect(check().getAttribute('aria-busy')).toBe('true')
    expect(check().disabled).toBe(true)
    expect(allByRole(host, 'status', 'Checking')).toHaveLength(1)
    await act(async () => check().click())
    expect(worker.asked.filter((t) => t === 'writing.review')).toHaveLength(1)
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

  it('says Looks good once, with no mark and one Rewrite: the review own next step', async () => {
    worker.review = { ok: true, score: 100, clean: true, issues: [], signals: NO_SIGNALS }
    await act(async () => root.render(<WritingScreen route={null} onBack={() => undefined} />))
    await typeText('I think the plan works.')
    await act(async () => check().click())
    const region = reviewRegion()!
    expect(region.querySelector('[data-testid="scribe-review-clean"]')?.textContent).toContain(
      'Looks good'
    )
    expect(allByRole(region, 'button', 'Rewrite draft')).toHaveLength(1)
    expect(allByRole(region, 'img', 'Off Grid AI Scribe')).toHaveLength(0)
    expect(allByRole(host, 'button', /Rewrite/)).toHaveLength(1)
  })
})
