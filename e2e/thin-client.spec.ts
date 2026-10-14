import { test, expect, type BrowserContext } from '@playwright/test'
import { startStubGateway, type StubGateway } from './fixtures/gateway'
import {
  launch,
  openPanel,
  openPairedPanel,
  pageWithPanel,
  pairPanel,
  send
} from './fixtures/extension'

test.describe('Desktop-owned run lifetime', () => {
  let context: BrowserContext
  let gateway: StubGateway | null
  async function openShop() {
    gateway = await startStubGateway('agent', 17881)
    ;({ context } = await launch(null, { grantAllSites: true }))
    await context.route('http://127.0.0.1:7878/**', (route) => route.abort())
    const result = await pageWithPanel(
      context,
      `${gateway.url.replace(/\/v1$/, '')}/pages/shop.html`
    )
    const { panel } = result
    await panel.getByRole('tab', { name: 'General' }).click()
    await panel.getByLabel('Desktop address').fill(gateway.url)
    await panel.getByRole('button', { name: 'Save address' }).click()
    await expect(
      panel.getByText('Address saved. Open Desktop settings to check the link or pair.')
    ).toBeVisible()
    await panel.getByRole('tab', { name: 'Desktop' }).click()
    await pairPanel(panel)
    return result
  }

  test.afterEach(async () => {
    await context?.close()
    await gateway?.close()
  })

  test('before pairing, no chat or local agent fallback is offered', async () => {
    ;({ context, gateway } = await launch('ok'))
    const panel = await openPanel(context)
    await expect(panel.getByRole('button', { name: 'Pair with desktop' })).toBeVisible()
    await expect(panel.getByRole('textbox', { name: 'Message' })).toHaveCount(0)
    await expect(panel.getByRole('button', { name: 'Vault', exact: true })).toHaveCount(0)
    expect(gateway?.chatBodies()).toHaveLength(0)
    await panel.screenshot({ path: 'e2e/screenshots/pro-pairing-gate.png' })
  })

  test('a paired panel opens the offline page when Desktop stops', async () => {
    ;({ context, gateway } = await launch('ok'))
    const panel = await openPairedPanel(context)
    await gateway!.close()
    gateway = null
    await panel.reload()
    await expect(panel.getByRole('heading', { name: 'Start Off Grid AI Desktop' })).toBeVisible()
    await expect(panel.getByText('127.0.0.1:7878', { exact: true })).toBeVisible()
    await expect(panel.getByRole('textbox', { name: 'Message' })).toHaveCount(0)
    // The page arrives in sequence; the address link is last, so its full opacity means settled.
    await expect(panel.getByRole('button', { name: 'Change desktop address' })).toHaveCSS(
      'opacity',
      '1'
    )
    await panel.screenshot({ path: 'e2e/screenshots/desktop-offline.png', animations: 'disabled' })
    await panel.getByRole('button', { name: 'Change desktop address' }).click()
    await panel.getByRole('tab', { name: 'General' }).click()
    await expect(panel.getByRole('textbox', { name: 'Desktop address' })).toBeVisible()
    await panel.getByRole('button', { name: 'Back', exact: true }).click()
    await expect(panel.getByRole('heading', { name: 'Start Off Grid AI Desktop' })).toBeVisible()
  })

  test('reloading the panel resumes the same running answer without starting a second request', async () => {
    ;({ context, gateway } = await launch('ok'))
    gateway!.pace.chatDelayMs = 3500
    const panel = await openPairedPanel(context)
    await send(panel, 'Keep this run through reload')
    await expect(panel.getByRole('button', { name: 'Stop', exact: true })).toBeVisible()
    await expect.poll(() => gateway!.chatBodies().length).toBe(1)
    await panel.reload()
    await expect(panel.getByText('Keep this run through reload')).toBeVisible()
    await expect(panel.getByText('Hello from the stub')).toBeVisible()
    await expect(panel.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0)
    expect(gateway!.chatBodies()).toHaveLength(1)
    await expect
      .poll(async () => (await gateway!.desktop.conversations()).map((c) => c.title))
      .toContain('Keep this run through reload')
  })

  test('history shows the raw title returned by Desktop', async () => {
    ;({ context, gateway } = await launch('ok'))
    const panel = await openPairedPanel(context)
    const prompt = 'x'.repeat(70)
    await send(panel, prompt)
    await expect(panel.getByText('Hello from the stub')).toBeVisible()
    await panel.getByRole('button', { name: 'Chat history' }).click()
    const drawer = panel.getByRole('dialog', { name: 'Chat history' })
    await expect(
      drawer.getByRole('button', { name: prompt.slice(0, 48), exact: true })
    ).toBeVisible()
    await expect(drawer.getByText(prompt.slice(0, 45) + '...', { exact: true })).toHaveCount(0)
  })

  test('closing the panel leaves its Desktop run active and reopening shows the result', async () => {
    ;({ context, gateway } = await launch('ok'))
    gateway!.pace.chatDelayMs = 2500
    const panel = await openPairedPanel(context)
    await send(panel, 'Finish while the panel is closed')
    await expect.poll(() => gateway!.chatBodies().length).toBe(1)
    await panel.close()
    const reopened = await openPairedPanel(context)
    await expect(reopened.getByText('Finish while the panel is closed')).toBeVisible()
    await expect(reopened.getByText('Hello from the stub')).toBeVisible()
    expect(gateway!.chatBodies()).toHaveLength(1)
  })

  for (const action of ['New chat', 'switch chat']) {
    test(`${action} detaches a running reply and reopening resumes it`, async () => {
      ;({ context, gateway } = await launch('ok'))
      const panel = await openPairedPanel(context)
      await send(panel, 'Earlier chat')
      await expect(panel.getByText('Hello from the stub')).toBeVisible()
      await panel.getByRole('button', { name: 'New chat' }).click()
      gateway!.pace.chatDelayMs = 6000
      await send(panel, 'Continue in Desktop')
      await expect(panel.getByRole('button', { name: 'Stop', exact: true })).toBeVisible()
      await expect.poll(() => gateway!.chatBodies().length).toBe(2)
      if (action === 'New chat') {
        await panel.getByRole('button', { name: 'New chat' }).click()
      } else {
        await panel.getByRole('button', { name: 'Chat history' }).click()
        await panel
          .getByRole('dialog', { name: 'Chat history' })
          .getByRole('button', { name: 'Earlier chat', exact: true })
          .click()
      }
      await expect(panel.getByText('Continue in Desktop')).toHaveCount(0)
      await panel.getByRole('button', { name: 'Chat history' }).click()
      await panel
        .getByRole('dialog', { name: 'Chat history' })
        .getByRole('button', { name: 'Continue in Desktop', exact: true })
        .click()
      await expect(panel.getByRole('button', { name: 'Stop', exact: true })).toBeVisible()
      await expect(panel.getByText('Hello from the stub')).toBeVisible({ timeout: 10000 })
      await expect(panel.getByText('Stopped.', { exact: true })).toHaveCount(0)
      expect(gateway!.chatBodies()).toHaveLength(2)
    })
  }

  test('New chat leaves a Desktop web task running and reopening resumes its view', async () => {
    const { panel, page } = await openShop()
    gateway!.desktop.webTask.pace.stepMs = 1200
    await send(panel, 'Search this store for boots')
    await expect(page.locator('offgrid-agent-pointer')).toHaveCount(1)
    await panel.getByRole('button', { name: 'New chat' }).click()
    expect(gateway!.desktop.webTask.latest(0)?.status).toBe('running')
    await expect(page.locator('offgrid-agent-pointer')).toHaveCount(1)
    await panel.getByRole('button', { name: 'Chat history' }).click()
    await panel
      .getByRole('dialog', { name: 'Chat history' })
      .getByRole('button', { name: 'Search this store for boots', exact: true })
      .click()
    await expect(panel.getByTestId('task-control-stop')).toBeVisible()
    await expect(
      panel.getByText('Searched the shop for boots. The first result is Trail boots.')
    ).toBeVisible({ timeout: 15000 })
    expect(gateway!.desktop.chatRequests).toHaveLength(1)
  })

  test('Stop cancels a Desktop web task and releases the browser pointer', async () => {
    const { panel, page: taskTab } = await openShop()
    gateway!.desktop.webTask.pace.stepMs = 1200
    const tabCount = context.pages().length
    await send(panel, 'Search this store for boots')
    await expect(taskTab.locator('offgrid-agent-pointer')).toHaveCount(1)
    await panel.getByTestId('task-control-stop').click()
    await expect.poll(() => gateway!.desktop.webTask.latest(0)?.status).toBe('stopped')
    await expect(taskTab.locator('offgrid-agent-pointer')).toHaveCount(0)
    expect(context.pages()).toHaveLength(tabCount)
    await expect(panel.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0)
  })
  test('Resend retains Agent mode and starts another Desktop web task', async () => {
    const { panel, page } = await openShop()
    await send(panel, 'Search this store for boots')
    const answer = panel.getByText('Searched the shop for boots. The first result is Trail boots.')
    await expect(answer).toBeVisible()
    await page.goto('http://127.0.0.1:17881/pages/shop.html')
    await page.bringToFront()
    await panel.getByRole('button', { name: 'Message actions' }).first().click()
    const tabCount = context.pages().length
    await panel.getByRole('menuitem', { name: 'Resend' }).click()
    await expect(page.getByText('Results for boots')).toBeVisible()
    await expect(answer).toBeVisible()
    expect(context.pages()).toHaveLength(tabCount)
    expect(gateway!.desktop.chatRequests).toHaveLength(2)
    expect(gateway!.desktop.chatRequests[1]?.branchFrom).toBe(0)
    expect(gateway!.desktop.chatRequests[1]?.history).toBeUndefined()
    await expect(panel.getByLabel('You', { exact: true })).toHaveCount(1)
    expect(gateway!.chatBodies()).toHaveLength(0)
  })
  test('a stopped browser worker resumes the Desktop run after the panel reloads', async () => {
    ;({ context, gateway } = await launch('ok'))
    gateway!.pace.chatDelayMs = 5000
    const panel = await openPairedPanel(context)
    await send(panel, 'Keep working after the browser worker stops')
    await expect.poll(() => gateway!.chatBodies().length).toBe(1)
    const cdp = await context.newCDPSession(panel)
    await cdp.send('ServiceWorker.enable')
    await cdp.send('ServiceWorker.stopAllWorkers')
    await panel.reload()
    await expect(panel.getByText('Keep working after the browser worker stops')).toBeVisible()
    await expect(panel.getByText('Hello from the stub')).toBeVisible({ timeout: 10000 })
    expect(gateway!.chatBodies()).toHaveLength(1)
  })
  test('switching tabs keeps a Desktop task and its answer in the starting chat', async () => {
    const { panel, page } = await openShop()
    gateway!.desktop.webTask.pace.stepMs = 900
    const tabCount = context.pages().length
    await send(panel, 'Search this store for boots')
    await expect(page.locator('offgrid-agent-pointer')).toHaveCount(1)
    const other = await context.newPage()
    await other.goto('http://127.0.0.1:17881/pages/login.html')
    await other.bringToFront()
    await expect(panel.getByText('Search this store for boots')).toHaveCount(0)
    await expect(page.getByText('Results for boots')).toBeVisible()
    await page.bringToFront()
    await expect(
      panel.getByText('Searched the shop for boots. The first result is Trail boots.')
    ).toBeVisible()
    expect(context.pages()).toHaveLength(tabCount + 1)
    await expect(other).toHaveURL(/login\.html$/)
    await expect(other.getByText('Results for boots')).toHaveCount(0)
  })
})
