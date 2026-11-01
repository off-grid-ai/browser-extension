import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import type { StubGateway } from './fixtures/gateway'
import { extensionId, launch, pageWithPanel, pairPanel } from './fixtures/extension'

// Scribe on what the person selected, against the stub desktop, on pages that copy real editors:
// Gmail's compose (a list of italic labels), a plain textarea, and page text outside any box.
// Writing picks the selection up, "Rewrite with Off Grid AI" rewrites it at once, and Replace
// writes over the selection only, formatted, as one undoable edit.

const PAGES = 'http://127.0.0.1:7878/pages'
const BODY = '[aria-label="Message Body"]'

let context: BrowserContext
let gateway: StubGateway | null

test.afterEach(async () => {
  await context?.close()
  await gateway?.close()
})

/** Select from the start of `from` to the end of `to` inside `box`, as a drag would. */
async function selectIn(page: Page, box: string, from: string, to: string): Promise<void> {
  await page.evaluate(
    ([sel, a, b]: readonly [string, string, string]) => {
      const root = document.querySelector(sel) as HTMLElement
      root.focus()
      if (root instanceof HTMLTextAreaElement) {
        root.setSelectionRange(root.value.indexOf(a), root.value.indexOf(b) + b.length)
        return
      }
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      const range = document.createRange()
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const text = n.textContent ?? ''
        if (text.includes(a) && range.collapsed) {
          range.setStart(n, text.indexOf(a))
        }
        if (text.includes(b)) {
          range.setEnd(n, text.indexOf(b) + b.length)
        }
      }
      document.getSelection()!.removeAllRanges()
      document.getSelection()!.addRange(range)
    },
    [box, from, to] as const
  )
}

async function setUp(page: string): Promise<{ page: Page; panel: Page }> {
  ;({ context, gateway } = await launch('ok', { grantAllSites: true }))
  const opened = await pageWithPanel(context, `${PAGES}/${page}`)
  const pairing = opened.panel.getByRole('button', { name: 'Pair with desktop' })
  await expect(pairing.or(opened.panel.getByRole('textbox', { name: 'Message' }))).toBeVisible()
  if (await pairing.isVisible()) {
    await pairPanel(opened.panel)
  }
  // The content script is registered for every page once the worker is up: load it again.
  await opened.page.reload()
  // Wide enough for the chip's gutter beside the field (the ui-library's placement).
  await opened.page.setViewportSize({ width: 1280, height: 640 })
  return opened
}

/**
 * What "Rewrite with Off Grid AI" does in the worker (background/shortcuts.ts): read the
 * selection from the frame the menu opened in, then hand the panel its route. Playwright cannot
 * open the browser's own context menu, so the worker is asked the same way here.
 */
async function rewriteFromMenu(page: string): Promise<void> {
  const id = await extensionId(context)
  const worker = context.serviceWorkers().find((w) => w.url().includes(`${id}/background.js`))!
  await worker.evaluate(async (file) => {
    const [tab] = await chrome.tabs.query({ url: `*://*/pages/${file}` })
    const reply = (await chrome.tabs.sendMessage(
      tab!.id!,
      { source: 'offgrid', payload: { type: 'scribe.focused' } },
      { frameId: 0 }
    )) as { payload: { text: string; markdown?: string; span?: object; editable?: false } }
    const read = reply.payload
    await chrome.storage.session.set({
      'offgrid.panel-route.v1': {
        view: 'writing',
        text: read.text,
        markdown: read.markdown,
        ...(read.editable === false
          ? {}
          : { target: { tabId: tab!.id, frameId: 0 }, span: read.span }),
        rewrite: true,
        at: Date.now()
      }
    })
  }, page)
}

/** Where the selection's last line ends, in the page's pixels: the chip sits just past it. */
async function selectionEnd(page: Page): Promise<{ x: number; y: number }> {
  return page.evaluate(() => {
    const rects = document.getSelection()!.getRangeAt(0).getClientRects()
    const last = rects[rects.length - 1]!
    return { x: last.right, y: last.top + last.height / 2 }
  })
}

test('Gmail: selecting shows Rewrite by the selection; one click, Enter, and the list is kept', async () => {
  const { page } = await setUp('gmail.html')
  await page.bringToFront()
  await page.getByRole('textbox', { name: 'Message Body' }).click()
  await expect(page.locator('offgrid-scribe')).toHaveCount(1)
  const before = await page.locator(BODY).innerHTML()
  await selectIn(page, BODY, 'We get specific', 'held to.')
  await page.mouse.up()
  await page.waitForTimeout(700)
  await page.screenshot({ path: 'e2e/screenshots/scribe-selection-chip-light.png' })

  // The chip is in a closed shadow root: pressed where it draws, beside the field (the
  // ui-library's placement), level with the line the selection ends on.
  const end = await selectionEnd(page)
  const field = (await page.locator(BODY).boundingBox())!
  await page.mouse.click(field.x + field.width + 8 + 40, end.y)
  await page.waitForTimeout(1500)
  await page.screenshot({ path: 'e2e/screenshots/scribe-selection-picker-light.png' })
  // The picker has focus and the stub's version is in: Enter replaces.
  await page.keyboard.press('Enter')
  await expect.poll(() => page.locator(BODY).innerHTML()).not.toBe(before)
  await expect(page.locator(`${BODY} li`)).toHaveCount(4)
  await expect(page.locator(`${BODY} li > i, ${BODY} li > em`)).toHaveCount(4)
  await expect(page.locator(`${BODY} li`).first()).toContainText('We run workshops to show')
})

test('Gmail: Writing picks up the selected items and Replace keeps the list and its labels', async () => {
  const { page, panel } = await setUp('gmail.html')
  await page.getByRole('textbox', { name: 'Message Body' }).click()
  await expect(page.locator('offgrid-scribe')).toHaveCount(1)
  await selectIn(page, BODY, 'We get specific', 'held to.')

  await panel.bringToFront()
  await panel.getByRole('button', { name: 'Writing' }).click()
  const selected = panel.getByRole('region', { name: 'Selected text in the page' })
  await expect(selected).toBeVisible()
  // The selection only, grown to its whole items, still a list with italic labels.
  await expect(selected.locator('li')).toHaveCount(2)
  await expect(selected.locator('em, i')).toHaveCount(2)
  await expect(selected).not.toContainText('Discovery')

  await panel.getByRole('button', { name: 'Rewrite draft' }).click()
  const replace = panel.getByRole('button', { name: /Replace/ })
  await expect(replace).toBeEnabled()
  await replace.click()

  const items = page.locator(`${BODY} li`)
  await expect(items).toHaveCount(4)
  await expect(page.locator(`${BODY} li > i, ${BODY} li > em`)).toHaveCount(4)
  // Outside the selection nothing moved.
  await expect(items.first()).toContainText('We run workshops to show')
  await expect(items.last()).toContainText('We ship in production')
  await expect(page.locator(BODY)).toContainText('Hi Sam,')
})

test('Rewrite with Off Grid AI rewrites the selection at once, and Replace is one undo', async () => {
  const { page, panel } = await setUp('gmail.html')
  await page.getByRole('textbox', { name: 'Message Body' }).click()
  const before = await page.locator(BODY).innerHTML()
  await selectIn(page, BODY, 'We ship in production', 'built in.')
  await rewriteFromMenu('gmail.html')

  await panel.bringToFront()
  // No Check first: the version is on its way as the screen opens.
  const replace = panel.getByRole('button', { name: /Replace/ })
  await expect(replace).toBeEnabled()
  await expect(panel.getByRole('region', { name: 'Selected text in the page' })).toContainText(
    'Build in sprints'
  )
  await replace.click()
  // Replaced: the box changed, and the list still has its four italic labels.
  await expect.poll(() => page.locator(BODY).innerHTML()).not.toBe(before)
  await expect(page.locator(`${BODY} li > i, ${BODY} li > em`)).toHaveCount(4)

  await page.bringToFront()
  await page.locator(BODY).focus()
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => page.locator(BODY).innerHTML()).toBe(before)
})

test('a textarea: Replace writes over the selection only', async () => {
  const { page, panel } = await setUp('textarea.html')
  await page.getByRole('textbox', { name: 'Message' }).click()
  await selectIn(page, '#msg', 'We should maybe', 'see it.')
  await rewriteFromMenu('textarea.html')

  await panel.bringToFront()
  const replace = panel.getByRole('button', { name: /Replace/ })
  await expect(replace).toBeEnabled()
  await replace.click()
  const value = await page.locator('#msg').inputValue()
  expect(value.startsWith('Hi team, I think the new report is good')).toBe(true)
})

test('page text outside a box is rewritten and copied with its formatting, as for Google Docs', async () => {
  const { page, panel } = await setUp('textarea.html')
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.evaluate(() => {
    document.getSelection()!.selectAllChildren(document.querySelector('#notes')!)
  })
  await rewriteFromMenu('textarea.html')
  await panel.bringToFront()
  const copy = panel.getByRole('button', { name: /Copy/ })
  await expect(copy).toBeEnabled()
  await expect(panel.getByRole('button', { name: /Replace/ })).toHaveCount(0)
  await copy.click()
  await expect(panel.getByRole('status')).toContainText('Copied with its formatting')
  // On the clipboard as a real list for editors that take HTML, and as plain text.
  const copied = await panel.evaluate(async () => {
    const [item] = await navigator.clipboard.read()
    const html = await (await item!.getType('text/html')).text()
    const plain = await (await item!.getType('text/plain')).text()
    return { html, plain }
  })
  expect(copied.html).toContain('<li>')
  expect(copied.plain).toContain('Ship the report on Friday')
  expect(copied.plain).not.toContain('- ')
})
