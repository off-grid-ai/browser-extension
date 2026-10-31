import { test, expect, type BrowserContext } from '@playwright/test'
import { startStubGateway, type StubGateway } from './fixtures/gateway'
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

  test("Take Over brings the task's tab forward; nothing else moves the person's focus", async () => {
    gateway = await startStubGateway('agent', 17881)
    ;({ context } = await launch(null, { grantAllSites: true }))
    await context.route('http://127.0.0.1:7878/**', (route) => route.abort())
    const shopUrl = 'http://127.0.0.1:17881/pages/shop.html'
    const { page: shop, panel } = await pageWithPanel(context, shopUrl)
    await panel.getByRole('tab', { name: 'General' }).click()
    await panel.getByLabel('Desktop address').fill(gateway.url)
    await panel.getByRole('button', { name: 'Save address' }).click()
    await panel.getByRole('tab', { name: 'Desktop' }).click()
    await pairPanel(panel)
    gateway.desktop.webTask.scenario.needsUser = true
    const id = new URL(panel.url()).host
    const worker = context.serviceWorkers().find((w) => w.url().includes(`${id}/background.js`))!
    const active = (url: string) =>
      worker.evaluate(async (u) => {
        const [tab] = await chrome.tabs.query({ url: u })
        return tab?.active === true
      }, url)
    const loginUrl = 'http://127.0.0.1:17881/pages/login.html'

    await send(panel, 'Search this store for boots')
    const card = panel.getByTestId('task-chat-card')
    await expect(card).toContainText('Sign in to continue', { timeout: 20_000 })
    // The task's page opens its sign-in in a new tab; that tab is the task's too.
    await shop.evaluate(() => window.open('/pages/login.html', '_blank'))
    await expect
      .poll(() =>
        worker.evaluate(async (u) => (await chrome.tabs.query({ url: u })).length, loginUrl)
      )
      .toBe(1)
    // The person goes back to the chat's tab, where the panel shows the task.
    await worker.evaluate(async (u) => {
      const [tab] = await chrome.tabs.query({ url: u })
      await chrome.tabs.update(tab!.id!, { active: true })
    }, shopUrl)
    await expect.poll(() => active(shopUrl)).toBe(true)
    await expect(card).toContainText('Sign in to continue')

    // Take Over: the person asked for the task's tab, so it comes forward.
    await card.getByTestId('task-control-takeover').click()
    await expect.poll(() => active(loginUrl)).toBe(true)
    // Handed over: the task no longer offers it.
    await expect(card.getByTestId('task-control-takeover')).toHaveCount(0, { timeout: 20_000 })
  })

  test('with the desktop paired, web_use works in the original tab and keeps its chat', async () => {
    gateway = await startStubGateway('agent', 17880)
    ;({ context } = await launch(null, { grantAllSites: true }))
    await context.route('http://127.0.0.1:7878/**', (route) => route.abort())
    const { page: shop, panel } = await pageWithPanel(
      context,
      'http://127.0.0.1:17880/pages/shop.html'
    )
    await panel.getByRole('tab', { name: 'General' }).click()
    await panel.getByLabel('Desktop address').fill(gateway.url)
    await panel.getByRole('button', { name: 'Save address' }).click()
    await expect(
      panel.getByText('Address saved. Open Desktop settings to check the link or pair.')
    ).toBeVisible()
    await panel.getByRole('tab', { name: 'Desktop' }).click()
    await pairPanel(panel)
    gateway!.desktop.webTask.pace.stepMs = 900
    const tabsBefore = context.pages().length

    // Agent is on by default once the model calls tools.

    await expect(panel.getByRole('button', { name: 'Remove Agent' })).toBeVisible()
    await send(panel, 'Search this store for boots')
    const taskTab = shop

    // OGAM's task row: one line saying what it is doing, the tab's live view, and Stop.
    const card = panel.getByTestId('task-chat-card')
    await expect(card).toContainText('Using Web Use: Search this store for boots')
    await expect(card.getByText('LIVE VIEW')).toBeVisible()
    await expect(card.getByTestId('task-control-stop')).toBeVisible()
    // What the desktop is doing right now, and its plan, as mobile's task card shows them.
    await expect(card).toContainText(/Finding the search box|Typing boots/, { timeout: 20_000 })
    await expect(card.getByTestId('task-plan')).toContainText('Search the shop for boots')
    await expect(taskTab.locator('offgrid-agent-pointer')).toHaveCount(1, { timeout: 20_000 })
    // Each step's screen, captured from the tab.
    await expect(card.getByRole('img', { name: 'Live view from this tab' })).toBeVisible({
      timeout: 20_000
    })
    await panel.screenshot({ path: 'e2e/screenshots/agent-desktop-web-use.png' })
    // While it runs, earlier screens are one step back, and Forward returns to live.
    const back = card.getByTestId('task-session-previous')
    if (await back.isEnabled()) {
      await back.click()
      await expect(card.getByText(/^Step \d+ of \d+$/)).toBeVisible()
      await card.getByTestId('task-session-next').click()
    }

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
    // The original page changed; no duplicate tab or new tab group was created.
    expect(context.pages().length).toBe(tabsBefore)
    await expect(shop.getByText('Results for boots')).toBeVisible()
    const [worker] = context.serviceWorkers()
    const groups = await worker!.evaluate(async () =>
      (await chrome.tabGroups.query({})).map((g) => g.title)
    )
    expect(groups.filter((title) => title?.startsWith('OGA'))).toEqual([])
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
      'calendar_list_events'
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
