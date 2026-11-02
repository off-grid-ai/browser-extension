import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { launch, openPanel } from './fixtures/extension'
import { locateInShadow, namesInShadow } from './fixtures/closed-shadow'

// Scribe's PR screenshots from a real Off Grid AI Desktop on 7878: the live check, the desktop's
// grammar and its chat model. Light only, synthetic text only. Opt-in:
//
//   OFFGRID_REAL_SCRIBE=1                   run these at all
//   OFFGRID_REAL_PAGES=http://127.0.0.1:N   e2e/fixtures/pages served on another loopback port
//   OFFGRID_REAL_PROFILE=<dir>              a browser profile already paired with the desktop
//
// Pair the profile first with scribe-real-pair.spec.ts; an unpaired profile fails here. Only the compose page and the panel's
// Writing screen are captured: no other panel screen, so nothing from the desktop's data shows.

test.describe.configure({ mode: 'serial' })
test.use({ actionTimeout: 30_000 })
test.skip(!process.env.OFFGRID_REAL_SCRIBE, 'needs a real Off Grid AI Desktop with Scribe')

const COMPOSE = `${process.env.OFFGRID_REAL_PAGES ?? ''}/compose.html`
const SHOTS = 'docs/pr-screenshots/feature-scribe-notes'
const TEXT =
  'I think teh plan works. The team has shipped the billing fix, and we will review it on Friday.'

const CLEAN = 'The team shipped the billing fix. We review it on Friday.'

/** Put the caret at the end of the compose box's line that holds `text`. */
async function caretAfter(page: Page, text: string): Promise<void> {
  await page.evaluate((t) => {
    const walker = document.createTreeWalker(document.getElementById('body')!, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const at = n.textContent?.indexOf(t) ?? -1
      if (at >= 0) {
        document.getElementById('body')!.focus()
        document.getSelection()!.collapse(n, at + t.length)
        return
      }
    }
    throw new Error(`no "${t}" in the compose box`)
  }, text)
}

/** Click a word in the compose box, as a person would: on the word's own text. */
async function clickWord(page: Page, word: string): Promise<void> {
  const at = await page.evaluate((w) => {
    const walker = document.createTreeWalker(document.getElementById('body')!, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const i = n.textContent?.indexOf(w) ?? -1
      if (i >= 0) {
        const range = document.createRange()
        range.setStart(n, i + 1)
        range.setEnd(n, i + 2)
        const r = range.getBoundingClientRect()
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
      }
    }
    return null
  }, word)
  expect(at).not.toBeNull()
  await page.mouse.click(at!.x, at!.y)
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
  await expect(
    panel.getByRole('textbox', { name: 'Message' }),
    'not paired: run scribe-real-pair.spec.ts with this profile first'
  ).toBeVisible({ timeout: 30_000 })
})

test.afterAll(async () => {
  await context?.close()
})

test('the page: underlines, the card from the word, accept, and Improve', async () => {
  test.setTimeout(180_000)
  const page = await context.newPage()
  await page.setViewportSize({ width: 900, height: 640 })
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto(COMPOSE)
  await page.getByRole('textbox', { name: 'Message body' }).click()
  await expect(page.locator('offgrid-scribe')).toHaveCount(1)
  // The checks are in once the badge counts what they found.
  await expect
    .poll(async () => (await namesInShadow(page, 'button')).some((n) => /writing issues?$/.test(n)))
    .toBe(true)
  await page.screenshot({ path: `${SHOTS}/scribe-page-underlines-light.png` })

  // A press on the word opens its card with the fix.
  await clickWord(page, 'recieve')
  await expect.poll(() => locateInShadow(page, 'button', 'Accept: receive')).not.toBeNull()
  await page.screenshot({ path: `${SHOTS}/scribe-page-card-above-light.png` })

  // Tab accepts the first suggestion.
  await page.keyboard.press('Tab')
  await expect(page.locator('#body')).toContainText('I will receive the files')
  await expect.poll(() => locateInShadow(page, 'button', 'Accept: receive')).toBeNull()
  await page.screenshot({ path: `${SHOTS}/scribe-page-accepted-light.png` })

  // Improve: typing, then a pause, shows the chip; Alt+Enter and the real chat model streams.
  await caretAfter(page, 'billing fix.')
  await page.keyboard.type(' We are close to done.')
  await expect
    .poll(() => locateInShadow(page, 'button', 'Improve paragraph'), { timeout: 4000 })
    .not.toBeNull()
  await page.screenshot({ path: `${SHOTS}/scribe-page-improve-chip-light.png` })
  await page.keyboard.press('Alt+Enter')
  await expect
    .poll(() => locateInShadow(page, 'group', 'Version 1 of 1'), { timeout: 20_000 })
    .not.toBeNull()
  await page.screenshot({ path: `${SHOTS}/scribe-page-improve-light.png` })
  await page.keyboard.press('Escape')
  await expect.poll(() => locateInShadow(page, 'group', 'Version 1 of 1')).toBeNull()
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
  const clean = panel.getByTestId('scribe-review-clean')
  await expect(clean).toBeVisible({ timeout: 60_000 })
  await expect(clean).toContainText('Looks good')
  await expect(clean.getByRole('button', { name: 'Rewrite draft' })).toBeVisible()
  await panel.screenshot({ path: `${SHOTS}/scribe-panel-clean-light.png` })

  // Reviewing shows first, then goes once the desktop's review is in.
  await panel.getByRole('textbox', { name: 'Text to check' }).fill(TEXT)
  await panel.getByRole('button', { name: 'Check' }).click()
  const summary = panel.getByTestId('scribe-review-summary')
  await expect(summary).toHaveAttribute('aria-busy', 'true')
  await expect(summary).toHaveAttribute('aria-busy', 'false', { timeout: 60_000 })
  await expect(
    panel.getByRole('region', { name: 'Writing review' }).getByRole('button', { name: /teh/ })
  ).toBeVisible()
  await panel.screenshot({ path: `${SHOTS}/scribe-panel-review-light.png` })

  await panel.getByRole('button', { name: 'Rewrite draft' }).click()
  // While the version streams, the picker's foot says Writing.
  const writing = panel.getByRole('status', { name: /^Writing/ })
  await expect(writing.first()).toBeVisible({ timeout: 60_000 })
  await panel.screenshot({ path: `${SHOTS}/scribe-panel-writing-light.png` })
  // Pasted text has no field to write back to, so the finished version offers Copy.
  await expect(panel.getByRole('group', { name: 'Version 1 of 1' })).toBeVisible({
    timeout: 60_000
  })
  await expect(writing).toHaveCount(0, { timeout: 60_000 })
  await expect(panel.getByRole('button', { name: /Copy/ })).toBeEnabled()
  await panel.screenshot({ path: `${SHOTS}/scribe-panel-rewrite-light.png` })
})
