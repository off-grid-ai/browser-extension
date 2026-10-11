import { test, expect, type BrowserContext } from '@playwright/test'
import type { StubGateway } from './fixtures/gateway'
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

  test('Stop cancels a Desktop web task and releases the browser pointer', async () => {
    ;({ context, gateway } = await launch('agent', { grantAllSites: true }))
    const { panel } = await pageWithPanel(context, 'http://127.0.0.1:7878/pages/shop.html')
    await pairPanel(panel)
    gateway!.desktop.webTask.pace.stepMs = 1200
    const opened = context.waitForEvent('page')
    await send(panel, 'Search this store for boots')
    const taskTab = await opened
    await expect(taskTab.locator('offgrid-agent-pointer')).toHaveCount(1)
    await panel.getByTestId('task-control-stop').click()
    await expect.poll(() => gateway!.desktop.webTask.latest(0)?.status).toBe('stopped')
    await expect(taskTab.locator('offgrid-agent-pointer')).toHaveCount(0)
    await expect(panel.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0)
  })
  test('Resend retains Agent mode and starts another Desktop web task', async () => {
    ;({ context, gateway } = await launch('agent', { grantAllSites: true }))
    const { panel, page } = await pageWithPanel(context, 'http://127.0.0.1:7878/pages/shop.html')
    await pairPanel(panel)
    await send(panel, 'Search this store for boots')
    const answer = panel.getByText('Searched the shop for boots. The first result is Trail boots.')
    await expect(answer).toBeVisible()
    await page.bringToFront()
    await panel.getByRole('button', { name: 'Message actions' }).first().click()
    const opened = context.waitForEvent('page')
    await panel.getByRole('menuitem', { name: 'Resend' }).click()
    const taskTab = await opened
    await expect(taskTab.getByText('Results for boots')).toBeVisible()
    await expect(answer).toBeVisible()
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
    ;({ context, gateway } = await launch('agent', { grantAllSites: true }))
    const { panel, page } = await pageWithPanel(context, 'http://127.0.0.1:7878/pages/shop.html')
    await pairPanel(panel)
    gateway!.desktop.webTask.pace.stepMs = 900
    const opened = context.waitForEvent('page')
    await send(panel, 'Search this store for boots')
    const taskTab = await opened
    const other = await context.newPage()
    await other.goto('http://127.0.0.1:7878/pages/login.html')
    await other.bringToFront()
    await expect(panel.getByText('Search this store for boots')).toHaveCount(0)
    await expect(taskTab.getByText('Results for boots')).toBeVisible()
    await page.bringToFront()
    await expect(
      panel.getByText('Searched the shop for boots. The first result is Trail boots.')
    ).toBeVisible()
    await expect(other).toHaveURL(/login\.html$/)
    await expect(other.getByText('Results for boots')).toHaveCount(0)
  })
})
