import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import type { StubGateway } from './fixtures/gateway'
import { launch, openPairedPanel } from './fixtures/extension'

// Scribe on a synthetic compose page and in the panel, light and dark, against the stub desktop.
// The live check runs for real in the extension's worker; the stub desktop has no chat model.

const COMPOSE = 'http://127.0.0.1:7878/pages/compose.html'
const SHOTS = 'docs/pr-screenshots/feature-scribe-notes'

/** Click a word in the compose box, as a person would, by its drawn position. */
async function clickWord(page: Page, word: string): Promise<void> {
  const box = await page.evaluate((w) => {
    const walker = document.createTreeWalker(document.getElementById('body')!, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const at = n.textContent?.indexOf(w) ?? -1
      if (at >= 0) {
        const range = document.createRange()
        range.setStart(n, at + 1)
        range.setEnd(n, at + 2)
        const r = range.getBoundingClientRect()
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
      }
    }
    return null
  }, word)
  expect(box).not.toBeNull()
  await page.mouse.click(box!.x, box!.y)
}

test.describe('Scribe', () => {
  let context: BrowserContext
  let gateway: StubGateway | null

  test.afterEach(async () => {
    await context?.close()
    await gateway?.close()
  })

  for (const scheme of ['light', 'dark'] as const) {
    test(`underlines, the badge and the issue card on a compose page (${scheme})`, async () => {
      ;({ context, gateway } = await launch('ok', { grantAllSites: true }))
      await openPairedPanel(context)
      const page = await context.newPage()
      await page.setViewportSize({ width: 900, height: 640 })
      await page.emulateMedia({ colorScheme: scheme })
      await page.goto(COMPOSE)
      await page.getByRole('textbox', { name: 'Message body' }).click()

      // The badge counts the two misspellings once the word list is in.
      await expect(page.locator('offgrid-scribe')).toHaveCount(1)
      await expect
        .poll(async () => page.evaluate(() => document.querySelector('offgrid-scribe') !== null))
        .toBe(true)
      await page.waitForTimeout(1500)
      await page.screenshot({ path: `${SHOTS}/scribe-page-underlines-${scheme}.png` })

      await clickWord(page, 'recieve')
      await page.waitForTimeout(600)
      await page.screenshot({ path: `${SHOTS}/scribe-page-card-${scheme}.png` })
    })

    test(`the Writing screen from the panel's top row (${scheme})`, async () => {
      ;({ context, gateway } = await launch('ok', { grantAllSites: true }))
      const panel = await openPairedPanel(context)
      await panel.emulateMedia({ colorScheme: scheme })
      await panel.getByRole('button', { name: 'Writing' }).click()
      await expect(panel.getByRole('region', { name: 'Writing', exact: true })).toBeVisible()
      await panel
        .getByRole('textbox', { name: 'Text to check' })
        .fill(
          'I think teh plan works. The team has shipped the billing fix, and we will review it on Friday.'
        )
      await panel.getByRole('button', { name: 'Check' }).click()
      await panel.waitForTimeout(800)
      await panel.screenshot({ path: `${SHOTS}/scribe-panel-review-${scheme}.png` })

      // One version, streamed by the stub desktop, shown against the original.
      await panel.getByRole('button', { name: 'Rewrite', exact: true }).click()
      await panel.waitForTimeout(800)
      await panel.screenshot({ path: `${SHOTS}/scribe-panel-rewrite-${scheme}.png` })
    })
  }
})
