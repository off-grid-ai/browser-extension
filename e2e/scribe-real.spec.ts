import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { launch, openPanel } from './fixtures/extension'

// Scribe's PR screenshots from a real Off Grid AI Desktop on 7878: the live check, the desktop's
// grammar and its chat model. Light only, synthetic text only. Opt-in:
//
//   OFFGRID_REAL_SCRIBE=1                   run these at all
//   OFFGRID_REAL_PAGES=http://127.0.0.1:N   e2e/fixtures/pages served on another loopback port
//   OFFGRID_REAL_PROFILE=<dir>              optional browser profile kept between runs (pairing)
//
// Pairing is confirmed in the desktop's own dialog. Only the compose page and the panel's
// Writing screen are captured: no other panel screen, so nothing from the desktop's data shows.

test.describe.configure({ mode: 'serial' })
test.use({ actionTimeout: 30_000 })
test.skip(!process.env.OFFGRID_REAL_SCRIBE, 'needs a real Off Grid AI Desktop with Scribe')

const COMPOSE = `${process.env.OFFGRID_REAL_PAGES ?? ''}/compose.html`
const SHOTS = 'docs/pr-screenshots/feature-scribe-notes'
const TEXT =
  'I think teh plan works. The team has shipped the billing fix, and we will review it on Friday.'

const CLEAN = 'The team shipped the billing fix. We review it on Friday.'

/** Where a word is drawn in the compose box: its first line box. */
async function wordBox(page: Page, word: string) {
  const box = await page.evaluate((w) => {
    const walker = document.createTreeWalker(document.getElementById('body')!, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const at = n.textContent?.indexOf(w) ?? -1
      if (at >= 0) {
        const range = document.createRange()
        range.setStart(n, at)
        range.setEnd(n, at + w.length)
        const r = range.getClientRects()[0]!
        return { left: r.left, top: r.top, width: r.width, height: r.height }
      }
    }
    return null
  }, word)
  expect(box).not.toBeNull()
  return box!
}

let context: BrowserContext
let panel: Page

test.beforeAll(async () => {
  ;({ context } = await launch(null, {
    grantAllSites: true,
    profileDir: process.env.OFFGRID_REAL_PROFILE ?? ''
  }))
  panel = await openPanel(context)
  await panel.emulateMedia({ colorScheme: 'light' })
})

test.afterAll(async () => {
  await context?.close()
})

test('pairs with the real desktop through its own confirm dialog', async () => {
  test.setTimeout(180_000)
  const chat = panel.getByRole('textbox', { name: 'Message' })
  const pair = panel.getByRole('button', { name: 'Pair with desktop' })
  await expect(chat.or(pair)).toBeVisible({ timeout: 30_000 })
  if (await chat.isVisible()) return
  await pair.click()
  // Confirm the matching challenge in the Desktop UI.
  await expect(chat).toBeVisible({ timeout: 150_000 })
})

test('the page: underlines, the card growing from the word, accept, and Improve', async () => {
  test.setTimeout(180_000)
  const page = await context.newPage()
  await page.setViewportSize({ width: 900, height: 640 })
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto(COMPOSE)
  await page.getByRole('textbox', { name: 'Message body' }).click()
  await expect(page.locator('offgrid-scribe')).toHaveCount(1)
  await page.waitForTimeout(3000)
  await page.screenshot({ path: `${SHOTS}/scribe-page-underlines-light.png` })

  // The card grows out of the word (a 400 ms arrival): one frame mid-way, then settled.
  const word = await wordBox(page, 'recieve')
  await page.mouse.click(word.left + 4, word.top + word.height / 2)
  await page.waitForTimeout(120)
  await page.screenshot({ path: `${SHOTS}/scribe-page-card-grow-light.png` })
  await page.waitForTimeout(800)
  await page.screenshot({ path: `${SHOTS}/scribe-page-card-above-light.png` })

  // Tab accepts the first suggestion: the card morphs (320 ms) before the fix lands.
  await page.keyboard.press('Tab')
  await page.waitForTimeout(120)
  await page.screenshot({ path: `${SHOTS}/scribe-page-accept-morph-light.png` })
  await page.waitForTimeout(1200)
  await expect(page.locator('#body')).toContainText('I will receive the files')
  await page.screenshot({ path: `${SHOTS}/scribe-page-accepted-light.png` })

  // Improve: typing, then a pause, shows the chip; Alt+Enter and the real chat model streams.
  const line = await wordBox(page, 'fix.')
  await page.mouse.click(line.left + line.width, line.top + line.height / 2)
  await page.keyboard.press('End')
  await page.keyboard.type(' We are close to done.')
  await page.waitForTimeout(4000)
  await page.screenshot({ path: `${SHOTS}/scribe-page-improve-chip-light.png` })
  await page.keyboard.press('Alt+Enter')
  await page.waitForTimeout(20_000)
  await page.screenshot({ path: `${SHOTS}/scribe-page-improve-light.png` })
  await page.keyboard.press('Escape')
  await page.close()
})

test('the Writing screen: a clean review, issues, and a rewrite', async () => {
  test.setTimeout(180_000)
  await panel.bringToFront()
  await panel.getByRole('button', { name: 'Writing' }).click()
  await expect(panel.getByRole('region', { name: 'Writing', exact: true })).toBeVisible()
  // Nothing to fix: "Looks good" once, with Rewrite as the next step.
  await panel.getByRole('textbox', { name: 'Text to check' }).fill(CLEAN)
  await panel.getByRole('button', { name: 'Check' }).click()
  await expect(panel.getByText('Looks good').first()).toBeVisible({ timeout: 60_000 })
  await panel.waitForTimeout(1000)
  await panel.screenshot({ path: `${SHOTS}/scribe-panel-clean-light.png` })

  await panel.getByRole('textbox', { name: 'Text to check' }).fill(TEXT)
  await panel.getByRole('button', { name: 'Check' }).click()
  await expect(panel.getByText(/Reviewing/)).toHaveCount(0, { timeout: 60_000 })
  await panel.waitForTimeout(1000)
  await panel.screenshot({ path: `${SHOTS}/scribe-panel-review-light.png` })

  await panel.getByRole('button', { name: 'Rewrite', exact: true }).click()
  // While the version streams, the picker's foot says Writing, shimmering.
  // A warm model streams in a second or two, so wait without polling gaps.
  await panel
    .getByRole('status')
    .filter({ hasText: /^Writing$/ })
    .waitFor({ state: 'visible', timeout: 60_000 })
  await panel.screenshot({ path: `${SHOTS}/scribe-panel-writing-light.png` })
  // Pasted text has no field to write back to, so the version offers Copy.
  await expect(panel.getByRole('group', { name: 'Version 1 of 1' })).toBeVisible({
    timeout: 60_000
  })
  await panel.waitForTimeout(8000)
  await panel.screenshot({ path: `${SHOTS}/scribe-panel-rewrite-light.png` })
})
