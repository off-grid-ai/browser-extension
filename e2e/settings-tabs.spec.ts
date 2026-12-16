import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { type StubGateway } from './fixtures/gateway'
import { launch, openSettings, pageWithPanel, pairPanel } from './fixtures/extension'

// The Models tab row in Settings is wider than the panel and hides its scrollbar, so a plain mouse needs
// two ways to reach the last tab: the vertical wheel scrolls the row sideways, and an arrow shows
// while there is more that way.

async function openModelSettings(context: BrowserContext): Promise<Page> {
  const { panel: page } = await pageWithPanel(context, 'http://127.0.0.1:7878/pages/login.html')
  await page.setViewportSize({ width: 320, height: 720 })
  await pairPanel(page)
  await openSettings(page, 'Models')
  return page
}

test.describe('settings tab row', () => {
  let context: BrowserContext
  let gateway: StubGateway | null

  test.afterEach(async () => {
    await context?.close()
    await gateway?.close()
  })

  test('the wheel scrolls the row sideways to the last tab', async () => {
    ;({ context, gateway } = await launch('ok'))
    const page = await openModelSettings(context)
    const row = page.getByRole('tablist', { name: 'Models' })
    const last = row.getByRole('tab', { name: 'Remote' })
    await expect(last).not.toBeInViewport({ ratio: 1 })

    await row.hover()
    for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 200)
    await expect(last).toBeInViewport({ ratio: 1 })
    await last.click()
    await expect(last).toHaveAttribute('aria-selected', 'true')
  })

  test('the right arrow shows while there is more, and reaches the last tab', async () => {
    ;({ context, gateway } = await launch('ok'))
    const page = await openModelSettings(context)
    const row = page.getByRole('tablist', { name: 'Models' })
    const last = row.getByRole('tab', { name: 'Remote' })
    const right = page.locator('[data-side-scroll="right"]').first()
    const left = page.locator('[data-side-scroll="left"]').first()
    await expect(right).toHaveCSS('opacity', '1')
    await expect(left).toHaveCSS('opacity', '0')

    for (let i = 0; i < 6 && !((await last.isVisible()) && (await isFullyInRow(page))); i++) {
      await right.click()
      await page.waitForTimeout(400)
    }
    await expect(last).toBeInViewport({ ratio: 1 })
    await expect(right).toHaveCSS('opacity', '0')
    await expect(left).toHaveCSS('opacity', '1')
    await page.screenshot({ path: 'e2e/screenshots/settings-tabs-end.png' })
  })
})

/** Whether the row is scrolled to its end. */
async function isFullyInRow(page: Page): Promise<boolean> {
  return page
    .getByRole('tablist', { name: 'Models' })
    .evaluate((el) => el.scrollLeft >= el.scrollWidth - el.clientWidth - 2)
}
