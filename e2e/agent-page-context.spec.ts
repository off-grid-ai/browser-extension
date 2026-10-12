import { test, expect } from '@playwright/test'
import { startStubGateway } from './fixtures/gateway'
import { launch, pageWithPanel, pairPanel, send } from './fixtures/extension'

test('Agent sends the current page identity and text to Desktop', async () => {
  const gateway = await startStubGateway('ok', 17879)
  const { context } = await launch(null, { grantAllSites: true })
  try {
    // Keep the synthetic profile away from a Desktop running on the usual port.
    await context.route('http://127.0.0.1:7878/**', (route) => route.abort())
    const url = 'http://127.0.0.1:17879/pages/shop.html'
    const { page, panel } = await pageWithPanel(context, url)
    await panel.getByRole('tab', { name: 'General' }).click()
    await panel.getByLabel('Desktop address').fill(gateway.url)
    await panel.getByRole('button', { name: 'Save address' }).click()
    await expect(
      panel.getByText('Address saved. Open Desktop settings to check the link or pair.')
    ).toBeVisible()
    await panel.getByRole('tab', { name: 'Desktop' }).click()
    await pairPanel(panel)
    await expect(panel.getByRole('button', { name: 'Remove Agent' })).toBeVisible()
    await send(panel, 'Check the unread notifications and suggest which need a reply')
    await expect.poll(() => gateway.desktop.chatRequests.length).toBe(1)
    const request = gateway.desktop.chatRequests[0]!
    expect(request.mode).toBe('agent')
    expect(request.tabId).toBeGreaterThan(0)
    expect(request.page?.title).toBe(await page.title())
    expect(request.page?.url).toBe(url)
    expect(request.page?.text).toContain(await page.locator('h1').innerText())
    expect(request.pageText).toBeUndefined()
    await expect(panel.getByText('Page', { exact: true })).toBeVisible()
  } finally {
    await context.close()
    await gateway.close()
  }
})
