import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import type { StubGateway } from './fixtures/gateway'
import { openScribePage, rewriteFromMenu as menuRewrite, selectIn } from './fixtures/scribe'
import { locateInShadow, pressInShadow } from './fixtures/closed-shadow'

// Scribe on what the person selected, against the stub desktop, on pages that copy real editors:
// Gmail's compose (a list of italic labels), a plain textarea, and page text outside any box.
// Writing picks the selection up, "Rewrite with Off Grid AI" rewrites it at once, and Replace
// writes over the selection only, formatted, as one undoable edit.

const BODY = '[aria-label="Message Body"]'

let context: BrowserContext
let gateway: StubGateway | null

test.afterEach(async () => {
  await context?.close()
  await gateway?.close()
})

async function setUp(file: string): Promise<{ page: Page; panel: Page }> {
  const opened = await openScribePage(file)
  ;({ context, gateway } = opened)
  return opened
}

const rewriteFromMenu = (file: string) => menuRewrite(context, file)

/** Each list item's left margin: replaced items line up with the ones around them. */
async function itemIndents(page: import('@playwright/test').Page): Promise<string[]> {
  return page
    .locator(`${BODY} li`)
    .evaluateAll((els) => els.map((el) => getComputedStyle(el).marginLeft))
}

test('Gmail: selecting shows Rewrite by the selection; one click, Enter, and the list is kept', async () => {
  const { page } = await setUp('gmail.html')
  await page.bringToFront()
  await page.getByRole('textbox', { name: 'Message Body' }).click()
  await expect(page.locator('offgrid-scribe')).toHaveCount(1)
  const before = await page.locator(BODY).innerHTML()
  await selectIn(page, BODY, 'We get specific', 'held to.')
  await page.mouse.up()
  await expect.poll(() => locateInShadow(page, 'button', 'Rewrite selection')).not.toBeNull()
  await page.screenshot({ path: 'e2e/screenshots/scribe-selection-chip-light.png' })

  // The chip is in a closed shadow root: pressed by role and name, through the browser's
  // accessibility tree, with a real mouse.
  await pressInShadow(page, 'button', 'Rewrite selection')
  // The stub's version is in.
  await expect.poll(() => locateInShadow(page, 'group', 'Version 1 of 1')).not.toBeNull()
  await page.screenshot({ path: 'e2e/screenshots/scribe-selection-picker-light.png' })
  // The picker has focus: Enter replaces.
  await page.keyboard.press('Enter')
  await expect.poll(() => page.locator(BODY).innerHTML()).not.toBe(before)
  await expect(page.locator(`${BODY} li`)).toHaveCount(4)
  await expect(page.locator(`${BODY} li > i, ${BODY} li > em`)).toHaveCount(4)
  await expect(page.locator(`${BODY} li`).first()).toContainText('We run workshops to show')
  expect(new Set(await itemIndents(page)).size).toBe(1)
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
  expect(new Set(await itemIndents(page)).size).toBe(1)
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
  // Copied: a notice says so; what landed on the clipboard is checked below.
  await expect(panel.getByRole('status')).toBeVisible()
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
