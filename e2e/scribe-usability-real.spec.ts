import { test, expect, type BrowserContext, type Page, type Worker } from '@playwright/test'
import { extensionId, launch, pageWithPanel } from './fixtures/extension'
import { locateInShadow, namesInShadow, pressInShadow } from './fixtures/closed-shadow'

// Scribe used the way a person uses it, on pages that copy real editors (Gmail's compose,
// Notion's blocks, a plain textarea), against a real Off Grid AI Desktop on 7878 with its chat
// model. Light only, synthetic text only. Opt-in, like scribe-real.spec.ts:
//
//   OFFGRID_REAL_SCRIBE=1                   run these at all
//   OFFGRID_REAL_PAGES=http://127.0.0.1:N   e2e/fixtures/pages served on another loopback port
//   OFFGRID_REAL_PROFILE=<dir>              a browser profile already paired with the desktop
//                                           (scribe-real-pair.spec.ts pairs one)
//   OFFGRID_SHOTS=<dir>                     where the screenshots go (default the PR folder)

test.describe.configure({ mode: 'serial' })
test.use({ actionTimeout: 30_000 })
test.skip(!process.env.OFFGRID_REAL_SCRIBE, 'needs a real Off Grid AI Desktop with Scribe')

const PAGES = process.env.OFFGRID_REAL_PAGES ?? ''
const SHOTS = process.env.OFFGRID_SHOTS ?? 'docs/pr-screenshots/feature-scribe-notes'

let context: BrowserContext

test.beforeAll(async () => {
  ;({ context } = await launch(null, {
    grantAllSites: true,
    profileDir: process.env.OFFGRID_REAL_PROFILE ?? ''
  }))
})

test.afterAll(async () => {
  await context?.close()
})

/** Select from `from` (its first character) to the end of `to`, as a drag with the mouse would. */
async function selectText(page: Page, box: string, from: string, to: string): Promise<void> {
  await page.evaluate(
    ([sel, a, b]: readonly [string, string, string]) => {
      const root = document.querySelector(sel)!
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
      ;(root as HTMLElement).focus()
      const s = document.getSelection()!
      s.removeAllRanges()
      s.addRange(range)
    },
    [box, from, to] as const
  )
  // A real drag ends with a mouseup: what the selection chip waits for.
  await page.mouse.up()
}

async function worker(ctx: BrowserContext): Promise<Worker> {
  const id = await extensionId(ctx)
  return ctx.serviceWorkers().find((w) => w.url().includes(`${id}/background.js`))!
}

const BODY = '[aria-label="Message Body"]'

/** A page beside a detached panel, both light, the content script loaded. */
async function open(file: string): Promise<{ page: Page; panel: Page }> {
  const { page, panel } = await pageWithPanel(context, `${PAGES}/${file}`)
  await page.setViewportSize({ width: 1280, height: 640 })
  await page.emulateMedia({ colorScheme: 'light' })
  await panel.emulateMedia({ colorScheme: 'light' })
  // The content script is registered for every page once the worker is up: load the page again.
  await page.reload()
  await page.bringToFront()
  return { page, panel }
}

test('Gmail: select, Rewrite by the selection, the version streams formatted, Enter replaces', async () => {
  test.setTimeout(240_000)
  const { page } = await open('gmail.html')
  await page.getByRole('textbox', { name: 'Message Body' }).click()
  await expect(page.locator('offgrid-scribe')).toHaveCount(1)
  // The badge and the checks settle first, as they do for a person reading their draft.
  await expect
    .poll(
      async () =>
        (await namesInShadow(page, 'button')).some((n) => /writing issues?$|^No issues$/.test(n)),
      { timeout: 4000 }
    )
    .toBe(true)
  const before = await page.locator(BODY).innerHTML()
  await selectText(page, BODY, 'We get specific', 'held to.')
  await expect.poll(() => locateInShadow(page, 'button', 'Rewrite selection')).not.toBeNull()
  await page.screenshot({ path: `${SHOTS}/scribe-selection-chip-light.png` })
  await pressInShadow(page, 'button', 'Rewrite selection')
  await expect.poll(() => locateInShadow(page, 'dialog', 'Rewrite')).not.toBeNull()
  await page.screenshot({ path: `${SHOTS}/scribe-selection-picker-streaming-light.png` })
  // The real model: wait for the version, then Enter replaces (the picker has focus).
  await expect
    .poll(() => locateInShadow(page, 'group', 'Version 1 of 1'), { timeout: 25_000 })
    .not.toBeNull()
  await page.screenshot({ path: `${SHOTS}/scribe-selection-picker-light.png` })
  await page.keyboard.press('Enter')
  await expect.poll(() => page.locator(BODY).innerHTML(), { timeout: 30_000 }).not.toBe(before)
  await expect(page.locator(`${BODY} li`)).toHaveCount(4)
  await expect(page.locator(`${BODY} li > i, ${BODY} li > em`)).toHaveCount(4)
  await expect(page.locator(`${BODY} li`).first()).toContainText('We run workshops')
  await expect.poll(() => locateInShadow(page, 'dialog', 'Rewrite')).toBeNull()
  await page.screenshot({ path: `${SHOTS}/scribe-selection-replaced-light.png` })
})

test('Writing from the panel picks up the selection, formatted', async () => {
  test.setTimeout(240_000)
  const { page, panel } = await open('gmail.html')
  await page.getByRole('textbox', { name: 'Message Body' }).click()
  await selectText(page, BODY, 'We run workshops', 'held to.')
  await panel.bringToFront()
  await panel.getByRole('button', { name: 'Writing' }).click()
  const selected = panel.getByRole('region', { name: 'Selected text in the page' })
  await expect(selected).toBeVisible()
  // The selection only, grown to its whole items, still a list.
  await expect(selected.locator('li').first()).toContainText('We run workshops')
  await expect(selected).not.toContainText('Discovery')
  // Reviewed: the summary was busy and is done.
  await expect(panel.getByTestId('scribe-review-summary')).toHaveAttribute('aria-busy', 'false', {
    timeout: 8000
  })
  await panel.screenshot({ path: `${SHOTS}/scribe-panel-selection-review-light.png` })
})

test('Notion and a plain textarea: the chip shows by a selection there too', async () => {
  test.setTimeout(120_000)
  const notion = await open('notion.html')
  const block = '[aria-label="Text block"]'
  await notion.page.locator(block).click()
  await selectText(notion.page, block, 'honestly there is', 'not final')
  await expect.poll(() => locateInShadow(notion.page, 'button', 'Rewrite selection')).not.toBeNull()
  await notion.page.screenshot({ path: `${SHOTS}/scribe-selection-chip-notion-light.png` })
  const plain = await open('textarea.html')
  await plain.page.locator('#msg').click()
  await plain.page.evaluate(() => {
    const el = document.querySelector<HTMLTextAreaElement>('#msg')!
    el.focus()
    el.setSelectionRange(el.value.indexOf('We should'), el.value.length)
  })
  await plain.page.mouse.up()
  await expect.poll(() => locateInShadow(plain.page, 'button', 'Rewrite selection')).not.toBeNull()
  await plain.page.screenshot({ path: `${SHOTS}/scribe-selection-chip-textarea-light.png` })
})

test('Right-click Rewrite: the panel rewrites the formatted selection at once, Replace in place', async () => {
  test.setTimeout(240_000)
  const { page, panel } = await open('gmail.html')
  await page.getByRole('textbox', { name: 'Message Body' }).click()
  await selectText(page, '[aria-label="Message Body"]', 'We ship in production', 'built in.')
  // What the menu click does (shortcuts.ts): read the selection from its frame, then the route.
  // Playwright cannot open the browser's own context menu, so the worker is asked the same way.
  const w = await worker(context)
  await w.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: '*://*/gmail.html' })
    const reply = (await chrome.tabs.sendMessage(
      tab!.id!,
      { source: 'offgrid', payload: { type: 'scribe.focused' } },
      { frameId: 0 }
    )) as { payload: { text: string; markdown?: string; span?: object } }
    await chrome.storage.session.set({
      'offgrid.panel-route.v1': {
        view: 'writing',
        text: reply.payload.text,
        markdown: reply.payload.markdown,
        span: reply.payload.span,
        target: { tabId: tab!.id, frameId: 0 },
        rewrite: true,
        at: Date.now()
      }
    })
  })
  await panel.bringToFront()
  const replace = panel.getByRole('button', { name: /Replace/ })
  await expect(replace).toBeVisible({ timeout: 30_000 })
  await expect(panel.getByRole('status', { name: /^Writing/ }).first()).toBeVisible()
  await panel.screenshot({ path: `${SHOTS}/scribe-panel-rightclick-streaming-light.png` })
  await expect(replace).toBeEnabled({ timeout: 120_000 })
  await panel.screenshot({ path: `${SHOTS}/scribe-panel-rightclick-light.png` })
  await replace.click()
  await page.bringToFront()
  await page.screenshot({ path: `${SHOTS}/scribe-panel-rightclick-replaced-light.png` })
  await expect(page.locator('[aria-label="Message Body"] li')).toHaveCount(4)
  await expect(page.locator(`${BODY} li > i, ${BODY} li > em`)).toHaveCount(4)
  // One edit: Cmd+Z puts the item back.
  await page.locator(BODY).focus()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(page.locator('[aria-label="Message Body"] li').last()).toContainText(
    'We ship in production, with governance and data protection built in.'
  )
})
