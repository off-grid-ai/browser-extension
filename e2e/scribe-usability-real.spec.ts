import { test, expect, type BrowserContext, type Page, type Worker } from '@playwright/test'
import { extensionId, launch, pageWithPanel } from './fixtures/extension'

// Scribe used the way a person uses it, on pages that copy real editors (Gmail's compose,
// Notion's blocks, a plain textarea), against a real Off Grid AI Desktop on 7878 with its chat
// model. Light only, synthetic text only. Opt-in, like scribe-real.spec.ts:
//
//   OFFGRID_REAL_SCRIBE=1                   run these at all
//   OFFGRID_REAL_PAGES=http://127.0.0.1:N   e2e/fixtures/pages served on another loopback port
//   OFFGRID_REAL_PROFILE=<dir>              a browser profile already paired with the desktop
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

test('Gmail: select part of the list, Writing picks it up, Rewrite, Replace keeps the list', async () => {
  test.setTimeout(240_000)
  const { page, panel } = await pageWithPanel(context, `${PAGES}/gmail.html`)
  await page.setViewportSize({ width: 1000, height: 720 })
  await page.emulateMedia({ colorScheme: 'light' })
  await panel.emulateMedia({ colorScheme: 'light' })
  // The content script is registered for every page once the worker is up: load the page again.
  await page.reload()
  await page.bringToFront()
  await page.getByRole('textbox', { name: 'Message Body' }).click()
  await expect(page.locator('offgrid-scribe')).toHaveCount(1)
  await selectText(page, '[aria-label="Message Body"]', 'We get specific', 'held to.')
  await page.waitForTimeout(1500)
  await page.screenshot({ path: `${SHOTS}/audit-gmail-selected-light.png` })

  // Writing from the panel's top row, with the selection still in the page.
  await panel.bringToFront()
  await panel.getByRole('button', { name: 'Writing' }).click()
  await panel.waitForTimeout(2500)
  await panel.screenshot({ path: `${SHOTS}/audit-panel-writing-light.png` })
  await expect(panel.getByRole('region', { name: 'Selected text in the page' })).toBeVisible()
  await panel.getByRole('button', { name: 'Rewrite', exact: true }).click()
  const replace = panel.getByRole('button', { name: /Replace/ })
  await expect(replace).toBeEnabled({ timeout: 120_000 })
  await panel.screenshot({ path: `${SHOTS}/audit-panel-selection-rewrite-light.png` })
  await replace.click()
  await page.bringToFront()
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${SHOTS}/audit-gmail-replaced-light.png` })
  // Written over the selection only: four items, each with its italic label.
  await expect(page.locator('[aria-label="Message Body"] li')).toHaveCount(4)
  await expect(
    page.locator('[aria-label="Message Body"] li > i, [aria-label="Message Body"] li > em')
  ).toHaveCount(4)
  await expect(page.locator('[aria-label="Message Body"] li').first()).toContainText(
    'We run workshops'
  )
})

test('Right-click Rewrite: the panel rewrites the formatted selection at once, Replace in place', async () => {
  test.setTimeout(240_000)
  const { page, panel } = await pageWithPanel(context, `${PAGES}/gmail.html`)
  await page.setViewportSize({ width: 1000, height: 720 })
  await page.emulateMedia({ colorScheme: 'light' })
  await panel.emulateMedia({ colorScheme: 'light' })
  await page.reload()
  await page.bringToFront()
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
  await panel.waitForTimeout(400)
  await panel.screenshot({ path: `${SHOTS}/audit-panel-rightclick-writing-light.png` })
  await expect(replace).toBeEnabled({ timeout: 120_000 })
  await panel.screenshot({ path: `${SHOTS}/audit-panel-rightclick-light.png` })
  await replace.click()
  await page.bringToFront()
  await page.screenshot({ path: `${SHOTS}/audit-gmail-rightclick-replaced-light.png` })
  await expect(page.locator('[aria-label="Message Body"] li')).toHaveCount(4)
  await expect(
    page.locator('[aria-label="Message Body"] li > i, [aria-label="Message Body"] li > em')
  ).toHaveCount(4)
  // One edit: Cmd+Z puts the item back.
  await page.keyboard.press('ControlOrMeta+z')
  await expect(page.locator('[aria-label="Message Body"] li').last()).toContainText(
    'We ship in production, with governance and data protection built in.'
  )
})
