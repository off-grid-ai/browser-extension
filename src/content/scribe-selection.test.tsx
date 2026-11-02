// @vitest-environment jsdom
// The selection chip: select text in a box Scribe checks and "Rewrite selection" sits by it once
// the drag ends; one press (or Alt+Shift+R) opens the picker on the selection, and Replace
// writes over the selection only, as one undoable edit. The real chip, rewriter, field adapter
// and fix history run on a page (./scribe-page.fixture.tsx); the worker, layout, editing
// commands and clock are fakes.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { panelBrowser } from '../../integration-tests/fixtures/browser/panel-browser'
import { asked } from '../../integration-tests/fixtures/scribe/desk'
import {
  closePages,
  installBrowserPage,
  layout,
  openPage,
  UNDO,
  type Page
} from '../../integration-tests/fixtures/scribe/page'

vi.mock('webextension-polyfill', async () => ({
  default: (await import('../../integration-tests/fixtures/browser/panel-browser')).panelBrowser
    .browser
}))

const TEXT = 'We shipped the fix. It is live now for everyone.'
const LIVE = [TEXT.indexOf('It is'), TEXT.length] as const

beforeAll(installBrowserPage)
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  panelBrowser.reset()
})
afterEach(() => {
  closePages()
  vi.useRealTimers()
})

const chip = (page: Page) => page.find('button', 'Rewrite selection')

describe('the selection chip', () => {
  it('shows by the selection once it settles, not while it is still changing', async () => {
    const page = await openPage({ textarea: TEXT })
    ;(page.el as HTMLTextAreaElement).setSelectionRange(...LIVE)
    document.dispatchEvent(new Event('selectionchange'))
    await page.settle(150)
    expect(chip(page)).toBeNull()
    await page.settle(50)
    expect(chip(page)).not.toBeNull()
    expect(chip(page)?.getAttribute('aria-keyshortcuts')).toBe('Alt+Shift+R')
  })

  it('waits for a drag to end', async () => {
    const page = await openPage({ textarea: TEXT })
    page.el.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    ;(page.el as HTMLTextAreaElement).setSelectionRange(...LIVE)
    document.dispatchEvent(new Event('selectionchange'))
    await page.settle(500)
    expect(chip(page)).toBeNull()

    page.el.dispatchEvent(new Event('pointerup', { bubbles: true }))
    await page.settle(200)
    expect(chip(page)).not.toBeNull()
  })

  it('opens the picker on the selection, and Replace writes over the selection only', async () => {
    const page = await openPage({ textarea: TEXT }, { versions: [['It is live ', 'for all.']] })
    await page.select(...LIVE)
    await page.press('Rewrite selection')

    expect(chip(page)).toBeNull()
    expect(page.find('dialog', 'Rewrite')).not.toBeNull()
    expect(asked('scribe.rewriteStart')).toEqual([
      expect.objectContaining({ text: 'It is live now for everyone.', action: 'improve' })
    ])
    await page.settle(100)
    await page.press('Replace')

    expect(page.text()).toBe('We shipped the fix. It is live for all.')
    await page.key(UNDO)
    expect(page.text()).toBe(TEXT)
  })

  it('Alt+Shift+R in the box opens the picker on the selection', async () => {
    const page = await openPage({ textarea: TEXT }, { versions: [['Live for all.']] })
    await page.select(...LIVE)
    const e = await page.key({ key: 'R', code: 'KeyR', altKey: true, shiftKey: true })
    expect(e.defaultPrevented).toBe(true)
    expect(asked('scribe.rewriteStart')).toEqual([
      expect.objectContaining({ text: 'It is live now for everyone.' })
    ])
  })

  it('leaves Alt+Shift+R to the page outside the box or with nothing selected', async () => {
    const page = await openPage({ textarea: TEXT })
    expect(
      (await page.key({ key: 'R', code: 'KeyR', altKey: true, shiftKey: true })).defaultPrevented
    ).toBe(false)
    await page.select(...LIVE)
    const elsewhere = document.body.appendChild(document.createElement('input'))
    const e = await page.key({ key: 'R', code: 'KeyR', altKey: true, shiftKey: true }, elsewhere)
    expect(e.defaultPrevented).toBe(false)
    expect(asked('scribe.rewriteStart')).toEqual([])
  })

  it('Esc puts it away until the selection changes', async () => {
    const page = await openPage({ textarea: TEXT })
    await page.select(...LIVE)
    await pressEscape(page)
    expect(chip(page)).toBeNull()

    await page.select(...LIVE)
    expect(chip(page)).toBeNull()

    await page.select(0, 10)
    expect(chip(page)).not.toBeNull()
  })

  it('is not offered for a selection with no words, or with Scribe off here', async () => {
    const page = await openPage({ textarea: 'Call 555 0100 today.' })
    await page.select(5, 13)
    expect(chip(page)).toBeNull()
    closePages()

    const off = await openPage({ textarea: TEXT }, { state: { state: 'off' } })
    await off.select(...LIVE)
    expect(chip(off)).toBeNull()
  })

  it('is not drawn while the selection is out of view', async () => {
    const page = await openPage({ textarea: TEXT })
    layout.drawn = false
    await page.select(...LIVE)
    expect(chip(page)).toBeNull()
    layout.drawn = true
    await page.select(0, 10)
    expect(chip(page)).not.toBeNull()
  })
})

/** Esc on the chip, as the person presses it there. */
async function pressEscape(page: Page) {
  const { act } = await import('react')
  await act(async () => {
    chip(page)!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    )
  })
  await page.settle()
}
