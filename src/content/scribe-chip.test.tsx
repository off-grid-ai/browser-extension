// @vitest-environment jsdom
// The Improve chip: after a pause in typing it offers the paragraph under the caret; one press
// rewrites that paragraph in place, and with no model it says so with "Load model". The real
// chip, rewriter, field adapter and fix history run on a page (./scribe-page.fixture.tsx); the
// worker, layout, editing commands and clock are fakes. The pause itself is the controller's
// timer (scribe.ts), so these tests call the chip's onPause as that timer does.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { panelBrowser } from '../../integration-tests/fixtures/browser/panel-browser'
import { asked, type DeskScript } from '../../integration-tests/fixtures/scribe/desk'
import {
  closePages,
  installBrowserPage,
  openPage,
  UNDO,
  type Page
} from '../../integration-tests/fixtures/scribe/page'

vi.mock('webextension-polyfill', async () => ({
  default: (await import('../../integration-tests/fixtures/browser/panel-browser')).panelBrowser
    .browser
}))

const PARAGRAPH = 'We shipped the fix today. It is live now for all of the accounts we have.'
const TEXT = `Hi Sam,\n${PARAGRAPH}\nThanks`

beforeAll(installBrowserPage)
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  panelBrowser.reset()
})
afterEach(() => {
  closePages()
  vi.useRealTimers()
})

/** The person types in the paragraph, then pauses. */
async function pauseIn(script: DeskScript = {}, text = TEXT): Promise<Page> {
  const page = await openPage({ textarea: text }, script)
  page.caret(text.indexOf('live'))
  page.actions.chip.onPause()
  await page.settle()
  return page
}

const chip = (page: Page) => page.find('button', /paragraph|Warming up|need a model/)

describe('the Improve chip', () => {
  it('offers the paragraph under the caret after a pause, and starts the model', async () => {
    const page = await pauseIn()
    expect(chip(page)?.getAttribute('aria-label')).toBe('Improve paragraph')
    expect(asked('scribe.warm')).toHaveLength(1)
  })

  it('says Warming up while the model starts, asking again now and then', async () => {
    const page = await pauseIn({ warming: true })
    expect(chip(page)?.getAttribute('aria-label')).toBe('Warming up…')
    await page.settle(2000)
    expect(asked('scribe.warm')).toHaveLength(2)
  })

  it('rewrites only that paragraph, under it, and Replace is one undoable edit', async () => {
    const page = await pauseIn({ versions: [['The fix is live ', 'for every account.']] })
    await page.press('Improve paragraph')

    expect(asked('scribe.rewriteStart')).toEqual([
      expect.objectContaining({ text: PARAGRAPH, context: expect.stringContaining('Hi Sam') })
    ])
    // The chip steps aside while its versions are open under the paragraph.
    expect(chip(page)).toBeNull()
    await page.settle(100)
    await page.press('Replace')

    expect(page.text()).toBe('Hi Sam,\nThe fix is live for every account.\nThanks')
    await page.key(UNDO)
    expect(page.text()).toBe(TEXT)
  })

  it('shows Writing a version while the model warms for the press', async () => {
    const page = await pauseIn({ versions: [{ warming: ['Better.'] }] })
    await page.press('Improve paragraph')
    expect(page.find('status', 'Writing a version')).not.toBeNull()
    await page.settle(100)
    expect(page.find('group', 'Version 1 of 1')?.textContent).toContain('Better.')
  })

  it('Alt+Enter in the box improves the paragraph', async () => {
    const page = await pauseIn({ versions: [['Better.']] })
    const e = await page.key({ key: 'Enter', altKey: true })
    expect(e.defaultPrevented).toBe(true)
    expect(asked('scribe.rewriteStart')).toHaveLength(1)
  })

  it('leaves Alt+Enter outside the box to the page', async () => {
    const page = await pauseIn({ versions: [['Better.']] })
    const elsewhere = document.body.appendChild(document.createElement('input'))
    const e = await page.key({ key: 'Enter', altKey: true }, elsewhere)
    expect(e.defaultPrevented).toBe(false)
    expect(asked('scribe.rewriteStart')).toEqual([])
  })

  it('does nothing when the paragraph changed since it was offered', async () => {
    const page = await pauseIn({ versions: [['Better.']] })
    ;(page.el as HTMLTextAreaElement).value = 'Hi Sam,\nAll new words here.'
    await page.press('Improve paragraph')
    expect(asked('scribe.rewriteStart')).toEqual([])
    expect(chip(page)).toBeNull()
  })

  it('goes away when the person types again', async () => {
    const page = await pauseIn()
    page.actions.chip.hide()
    page.ctx.draw()
    await page.settle()
    expect(chip(page)).toBeNull()
  })

  it('stays put while its rewrite is on its way', async () => {
    const page = await pauseIn({ versions: [['Half ', 'done.']] })
    await page.press('Improve paragraph')
    page.actions.chip.hide()
    page.actions.chip.onPause()
    await page.press('Close')
    expect(chip(page)?.getAttribute('aria-label')).toBe('Improving paragraph')
  })

  it('is not offered in a one-line box, or with Scribe off here', async () => {
    const one = await openPage({ input: PARAGRAPH })
    one.caret(5)
    one.actions.chip.onPause()
    await one.settle()
    expect(chip(one)).toBeNull()
    closePages()

    const off = await openPage({ textarea: TEXT }, { state: { state: 'off' } })
    off.caret(TEXT.indexOf('live'))
    off.actions.chip.onPause()
    await off.settle()
    expect(chip(off)).toBeNull()
  })
})

describe('with no model loaded', () => {
  it('says so with Load and the model the desktop will load, which loads it', async () => {
    const page = await pauseIn({
      versions: [{ fail: 'no_model' }],
      model: { id: 'qwen', name: 'Qwen 3' }
    })
    await page.press('Improve paragraph')
    await page.settle()

    // No dead card under the paragraph: the chip says it.
    expect(page.find('dialog', 'Rewrite')).toBeNull()
    expect(chip(page)?.getAttribute('aria-label')).toBe('Rewrites need a model')
    expect(asked('scribe.modelToLoad')).toHaveLength(1)

    await page.press('Load Qwen 3')
    expect(asked('scribe.loadModel')).toEqual([expect.objectContaining({ isTrusted: false })])
    expect(chip(page)?.getAttribute('aria-label')).toBe('Improve paragraph')
  })

  it('names no model until the desktop says which, and the notice folds away', async () => {
    const page = await pauseIn({ versions: [{ fail: 'no_model' }] })
    await page.press('Improve paragraph')
    expect(page.find('button', 'Load a model')).not.toBeNull()
    expect(chip(page)?.getAttribute('aria-expanded')).toBe('true')
    await page.press('Rewrites need a model')
    expect(chip(page)?.getAttribute('aria-expanded')).toBe('false')
    await page.press('Rewrites need a model')
    expect(chip(page)?.getAttribute('aria-expanded')).toBe('true')
  })
})
