// @vitest-environment jsdom
// The "Check writing on every site" frame in Scribe's card: the person presses Allow, the browser
// asks for every site, and whatever the answer the frame tells the card it is done. Only the
// browser is fake: the in-memory panel browser, with the permission prompt the person answers.
// The frame's size comes from the browser's layout, which jsdom has not got: a ResizeObserver
// that reports when the test says the frame was laid out.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { panelBrowser } from '../../integration-tests/fixtures/browser/panel-browser'
import { ALL_SITES } from '@shared/bridge/task-access'
import { SCRIBE_COPY } from '@shared/writing/copy'

vi.mock('webextension-polyfill', async () => ({
  default: (await import('../../integration-tests/fixtures/browser/panel-browser')).panelBrowser
    .browser
}))

/** The browser's permission prompt: what it was asked, and the person's answer. */
const prompt = {
  asked: [] as unknown[],
  answer: (): Promise<boolean> => Promise.resolve(true)
}
Object.assign(panelBrowser.browser.permissions, {
  request: (permissions: unknown) => {
    prompt.asked.push(structuredClone(permissions))
    return prompt.answer()
  }
})

/** The browser's layout: every observer the frame made, to report a size through. */
const layout: Array<() => void> = []
class FakeResizeObserver {
  constructor(private readonly report: () => void) {}
  observe() {
    layout.push(() => this.report())
  }
  disconnect() {}
  unobserve() {}
}

/** What the frame posted to the card around it. */
let told: unknown[] = []
const hear = (e: MessageEvent) => told.push(e.data)

beforeEach(async () => {
  panelBrowser.reset()
  prompt.asked = []
  prompt.answer = () => Promise.resolve(true)
  layout.length = 0
  told = []
  document.body.replaceChildren()
  vi.stubGlobal('ResizeObserver', FakeResizeObserver)
  window.addEventListener('message', hear)
  vi.resetModules()
  await import('./main')
  // The frame draws once its language has loaded.
  await vi.waitFor(() => expect(document.querySelector('button')).not.toBeNull())
})

afterEach(() => {
  window.removeEventListener('message', hear)
  vi.unstubAllGlobals()
})

/** Wait until the card has been told something: the message event is the frame's real post. */
async function heard(count: number) {
  while (told.length < count) {
    await new Promise((resolve) => window.addEventListener('message', resolve, { once: true }))
  }
}

/** The frame's one button: by role, the only one there is. */
const allow = () => {
  const buttons = document.querySelectorAll<HTMLButtonElement>('button')
  expect(buttons).toHaveLength(1)
  return buttons[0]!
}

describe('the all-sites frame', () => {
  it('offers one button and says nothing leaves the computer', () => {
    expect(allow()).toBeDefined()
    expect(document.body.textContent).toContain(SCRIBE_COPY.allSitesWhy)
  })

  it('reports its height to the card as it is laid out', async () => {
    layout.forEach((report) => report())
    await heard(1)
    expect(told).toEqual([{ offgridFrame: 'size', height: 0 }])
  })

  it('granted, asks the browser for every site, then closes and gives focus back', async () => {
    allow().click()
    await heard(1)
    expect(prompt.asked).toEqual([ALL_SITES])
    expect(told).toEqual([{ offgridFrame: 'close', refocus: true }])
  })

  it('declined, still closes and gives focus back', async () => {
    prompt.answer = () => Promise.resolve(false)
    allow().click()
    await heard(1)
    expect(told).toEqual([{ offgridFrame: 'close', refocus: true }])
  })

  it('when the browser cannot ask, still closes', async () => {
    prompt.answer = () =>
      Promise.reject(new Error('This function must be called during a user gesture'))
    allow().click()
    await heard(1)
    expect(told).toEqual([{ offgridFrame: 'close', refocus: true }])
  })
})
