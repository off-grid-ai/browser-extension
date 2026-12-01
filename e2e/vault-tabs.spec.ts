import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { type StubGateway } from './fixtures/gateway'
import { launch, pageWithPanel, pairPanel } from './fixtures/extension'

// The vault's item-type row scrolls sideways in a narrow panel. The highlight must sit on the
// selected tab, also after a tab before it widens (a font arriving late), which leaves the
// row's own box the same size.

const LOGIN = 'http://127.0.0.1:7878/pages/login.html'

/** How far the highlight is from the selected tab, in px, on each side. */
async function pillOffset(panel: Page): Promise<{ left: number; right: number }> {
  return panel.evaluate(() => {
    const list = document.querySelector('[role="tablist"][aria-label="Item type"]')
    const pill = list?.querySelector('[data-og-pill]')
    const tab = list?.querySelector('[role="tab"][aria-selected="true"]')
    if (!pill || !tab) throw new Error('tab row not found')
    const a = pill.getBoundingClientRect()
    const b = tab.getBoundingClientRect()
    return { left: Math.abs(a.left - b.left), right: Math.abs(a.right - b.right) }
  })
}

test.describe('vault item-type tabs', () => {
  let context: BrowserContext
  let gateway: StubGateway | null

  test.afterEach(async () => {
    await context?.close()
    await gateway?.close()
  })

  test('the highlight stays on the selected tab when an earlier tab widens', async () => {
    ;({ context, gateway } = await launch('ok'))
    const { panel } = await pageWithPanel(context, LOGIN)
    await panel.setViewportSize({ width: 360, height: 720 })
    await pairPanel(panel)
    await panel.getByRole('button', { name: 'Vault', exact: true }).click()

    const tabs = panel.getByRole('tablist', { name: 'Item type' })
    await tabs.getByRole('tab', { name: 'Authenticator' }).click()
    await expect.poll(async () => (await pillOffset(panel)).left, { timeout: 3000 }).toBeLessThan(1)

    // An earlier label widens without the row changing size.
    await tabs.getByRole('tab', { name: 'Passwords' }).evaluate((el) => {
      ;(el as HTMLElement).style.letterSpacing = '4px'
    })
    await expect
      .poll(
        async () => {
          const o = await pillOffset(panel)
          return Math.max(o.left, o.right)
        },
        { timeout: 3000 }
      )
      .toBeLessThan(1)
    await panel.screenshot({ path: 'e2e/screenshots/vault-tabs-authenticator.png' })
  })

  test('the row draws no card edge and no scrollbar, even under the pointer', async () => {
    ;({ context, gateway } = await launch('ok'))
    const { panel } = await pageWithPanel(context, LOGIN)
    await panel.setViewportSize({ width: 360, height: 720 })
    await pairPanel(panel)
    await panel.getByRole('button', { name: 'Vault', exact: true }).click()

    const tabs = panel.getByRole('tablist', { name: 'Item type' })
    await tabs.hover()
    // Give the alive conductor time to discover boxes and light the one under the pointer.
    await panel.waitForTimeout(1500)
    const row = await tabs.evaluate((el: HTMLElement) => {
      const cs = getComputedStyle(el)
      return {
        living: el.hasAttribute('data-og-living'),
        // Headless draws overlay scrollbars, so the size below alone cannot catch a visible bar.
        scrollbarWidth: cs.scrollbarWidth,
        outline: cs.outlineStyle === 'none' ? 0 : parseFloat(cs.outlineWidth),
        scrollbar: el.offsetHeight - el.clientHeight - 2 * parseFloat(cs.borderTopWidth)
      }
    })
    expect(row).toEqual({ living: false, scrollbarWidth: 'none', outline: 0, scrollbar: 0 })
    await panel.screenshot({ path: 'e2e/screenshots/vault-tabs-hover.png' })
  })
})
