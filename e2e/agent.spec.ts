import { test, expect, type BrowserContext } from '@playwright/test'
import type { StubGateway } from './fixtures/gateway'
import { launch, pageWithPanel, pairPanel, send } from './fixtures/extension'

// Agent mode on a real tab: the panel (in its own window, as a detached panel would be)
// drives a synthetic store page through the worker and content script. The "model" is the
// stub's scripted tool calls; the tools, validation, injection and DOM actions are real.

test.describe('agent mode', () => {
  let context: BrowserContext
  let gateway: StubGateway | null

  test.afterEach(async () => {
    await context?.close()
    await gateway?.close()
  })

  test('with the desktop paired, a web task goes to its web_use, in its own labeled tab, step by step', async () => {
    // Asked for: "why isn't it just using what OGAD does?" With the desktop paired, Agent mode is
    // its web_use: it plans and does the task in a copy of the chat's tab (same page, same
    // sign-ins), grouped as "Off Grid AI" so it is plain which tab it drives; the panel shows it
    // as OGAM does (one Web Use row, live view, step replay) and answers with its result.
    ;({ context, gateway } = await launch('agent', { grantAllSites: true }))
    const { page: shop, panel } = await pageWithPanel(
      context,
      'http://127.0.0.1:7878/pages/shop.html'
    )
    await pairPanel(panel)
    gateway!.desktop.webTask.pace.stepMs = 900
    const tabsBefore = context.pages().length

    // Agent is on by default once the model calls tools.

    await expect(panel.getByRole('button', { name: 'Remove Agent' })).toBeVisible()
    const opened = context.waitForEvent('page')
    await send(panel, 'Search this store for boots')
    const taskTab = await opened

    // OGAM's task row: one line saying what it is doing, the tab's live view, and Stop.
    const card = panel.getByTestId('task-chat-card')
    await expect(card).toContainText('Using Web Use: Search this store for boots')
    await expect(card.getByText('LIVE VIEW')).toBeVisible()
    await expect(card.getByTestId('task-control-stop')).toBeVisible()
    // What the desktop is doing right now; its raw plan is not shown.
    await expect(card).toContainText(/Finding the search box|Typing boots/, { timeout: 20_000 })
    await expect(panel.getByText('Search the shop for boots')).toHaveCount(0)
    await expect(taskTab.locator('offgrid-agent-pointer')).toHaveCount(1, { timeout: 20_000 })
    // Each step's screen, captured from the tab.
    await expect(card.getByRole('img', { name: 'Live view from this tab' })).toBeVisible({
      timeout: 20_000
    })
    await panel.screenshot({ path: 'e2e/screenshots/agent-desktop-web-use.png' })

    // The search loaded a new page: the working bar is back on it before the next step.
    await expect(taskTab.getByText('Results for boots')).toBeVisible({ timeout: 20_000 })
    await expect(taskTab.locator('offgrid-agent-pointer')).toHaveCount(1)

    await expect(
      panel.getByText('Searched the shop for boots. The first result is Trail boots.')
    ).toBeVisible({
      timeout: 30_000
    })
    // Settled: "Web Use", and opening it replays each step's screen.
    await expect(card).not.toContainText('Using Web Use')
    await card.getByTestId('tool-result-accordion-web_use').click()
    await expect(card.getByTestId('task-session-playback')).toBeVisible()
    await expect(card.getByText(/^Step \d+ of \d+$/)).toBeVisible()
    await card.getByTestId('task-session-scrubber').fill('0')
    await expect(card.getByText(/^Step 1 of \d+$/)).toBeVisible()
    await panel.screenshot({ path: 'e2e/screenshots/agent-desktop-web-use-replay.png' })
    await card.getByTestId('task-session-open-fullscreen').click()
    await panel.getByRole('button', { name: 'Close full screen' }).click()
    // It worked in one tab of its own, labeled, and left the user's tab as it was.
    expect(context.pages().length).toBe(tabsBefore + 1)
    await expect(shop.getByText('Results for boots')).toHaveCount(0)
    const [worker] = context.serviceWorkers()
    const groups = await worker!.evaluate(async () =>
      (await chrome.tabGroups.query({})).map((g) => g.title)
    )
    expect(groups).toContain('Off Grid AI')
    // The browser sends no model request for an agent task; Desktop owns execution.
    expect(gateway?.chatBodies()).toHaveLength(0)
    // That next step is the placeholder, and Tab takes it.
    const box = panel.getByRole('textbox', { name: 'Message' })
    await expect(box).toHaveAttribute('placeholder', 'Add Trail boots to the cart (Tab)', {
      timeout: 20_000
    })
    await box.focus()
    await panel.keyboard.press('Tab')
    await expect(box).toHaveValue('Add Trail boots to the cart')
    await panel.screenshot({ path: 'e2e/screenshots/agent-next-step.png' })
  })

  test('shows Desktop tool results after pairing', async () => {
    // Desktop runs non-browser tools without an all-sites browser grant.
    ;({ context, gateway } = await launch('agent'))
    const { panel } = await pageWithPanel(context, 'http://127.0.0.1:7878/pages/shop.html')
    await pairPanel(panel)

    // Agent is on by default once the model calls tools.

    await expect(panel.getByRole('button', { name: 'Remove Agent' })).toBeVisible()
    await send(panel, "What's on my calendar today?")

    await expect(panel.getByText('From your desktop calendar: demo events found.')).toBeVisible()
    await panel.getByRole('button', { name: 'Work done' }).click()
    await expect(panel.getByRole('list', { name: 'Tool calls' })).toContainText(
      'Off Grid AI Desktop: calendar list events'
    )
    await panel.screenshot({ path: 'e2e/screenshots/agent-desktop-tool.png' })
  })
  test('the close button closes the panel', async () => {
    ;({ context, gateway } = await launch('ok'))
    const { panel } = await pageWithPanel(context, 'http://127.0.0.1:7878/pages/shop.html')
    const closed = panel.waitForEvent('close')
    // The click closes the page it is in; Playwright may report that as the target closing.
    await panel
      .getByRole('button', { name: 'Close', exact: true })
      .click()
      .catch(() => undefined)
    await closed
    expect(panel.isClosed()).toBe(true)
  })

  test('vault, settings and close stay on every screen', async () => {
    ;({ context, gateway } = await launch('ok'))
    const { panel } = await pageWithPanel(context, 'http://127.0.0.1:7878/pages/shop.html')
    await pairPanel(panel)
    await panel.getByRole('button', { name: 'Vault', exact: true }).click()
    const vault = panel.getByRole('region', { name: 'Vault' })
    await expect(vault.getByRole('button', { name: 'Vault', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    await panel.screenshot({ path: 'e2e/screenshots/nav-on-vault.png', animations: 'disabled' })
    // Straight from the vault to settings, no Back first.
    await vault.getByRole('button', { name: 'Settings', exact: true }).click()
    const settings = panel.getByRole('region', { name: 'Settings' })
    await expect(settings).toBeVisible()
    const closed = panel.waitForEvent('close')
    await settings
      .getByRole('button', { name: 'Close', exact: true })
      .click()
      .catch((error: unknown) => {
        if (!panel.isClosed()) {
          throw error
        }
      })
    await closed
    expect(panel.isClosed()).toBe(true)
  })
})
