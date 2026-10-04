import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import type { StubGateway } from './fixtures/gateway'
import { PRO } from './fixtures/desktop-bridge'
import { launch, openPanel } from './fixtures/extension'

// Web tasks from Off Grid AI Desktop in this browser (Tasks > Web Use > Default browser),
// end to end in real Chromium: the sealed live socket, the tab fence, and chrome.debugger
// driving a real tab. The desktop side is the stub gateway speaking the real protocol.

const SHOP = 'http://127.0.0.1:7878/pages/shop.html'

async function pairWithTasks(panel: Page): Promise<void> {
  await panel.getByRole('button', { name: 'Settings' }).click()
  await panel.getByRole('tab', { name: 'Desktop' }).click()
  await panel.getByRole('button', { name: 'Pair with desktop' }).click()
  await expect(panel.getByText('Paired', { exact: true })).toBeVisible()
}

test.describe('web tasks in this browser', () => {
  let context: BrowserContext
  let gateway: StubGateway | null

  test.afterEach(async () => {
    await context?.close()
    await gateway?.close()
  })

  test('the desktop opens a tab of its own and drives it through chrome.debugger', async () => {
    ;({ context, gateway } = await launch('ok', { grantDebugger: true }))
    gateway!.desktop.features = { ...PRO, browserTasks: true }
    const panel = await openPanel(context)
    await pairWithTasks(panel)
    await expect(panel.getByText(/^On\. Web tasks from Off Grid AI Desktop/)).toBeVisible()
    await panel.screenshot({ path: 'e2e/screenshots/browser-tasks-on.png', animations: 'disabled' })

    const desk = await gateway!.desktop.browser()
    const tab = (await desk.request('tab.create', { url: SHOP })) as { tabId: number }
    await desk.request('cdp.attach', { tabId: tab.tabId })
    await expect.poll(() => context.pages().some((p) => p.url().startsWith(SHOP))).toBe(true)
    const shop = context.pages().find((p) => p.url().startsWith(SHOP))!
    await shop.waitForLoadState()

    // The page's own target, answered by the extension (chrome.debugger has no Target domain).
    const info = (await desk.request('cdp.send', {
      tabId: tab.tabId,
      method: 'Target.getTargetInfo'
    })) as {
      targetInfo: { targetId: string; url: string }
    }
    expect(info.targetInfo.targetId).toMatch(/\w+/)

    const title = (await desk.request('cdp.send', {
      tabId: tab.tabId,
      method: 'Runtime.evaluate',
      params: { expression: 'document.title', returnByValue: true }
    })) as { result: { value: string } }
    expect(title.result.value).toBe('Synthetic Outfitters')

    // Type the way Playwright does: focus, then real input events.
    await desk.request('cdp.send', {
      tabId: tab.tabId,
      method: 'Runtime.evaluate',
      params: { expression: "document.querySelector('[name=q]').focus()" }
    })
    await desk.request('cdp.send', {
      tabId: tab.tabId,
      method: 'Input.insertText',
      params: { text: 'trail boots' }
    })
    await expect(shop.getByLabel('Search products')).toHaveValue('trail boots')
    await shop.screenshot({ path: 'e2e/screenshots/browser-tasks-driven-tab.png' })

    // Events come back for the task's tab.
    await desk.request('cdp.send', { tabId: tab.tabId, method: 'Page.enable' })
    await desk.request('cdp.send', { tabId: tab.tabId, method: 'Page.reload' })
    await expect
      .poll(() => desk.events.some((e) => e.data.method === 'Page.loadEventFired'))
      .toBe(true)
  })

  test('the in-page path Firefox uses: Playwright tools answered by the extension', async () => {
    ;({ context, gateway } = await launch('ok', { grantDebugger: true }))
    gateway!.desktop.features = { ...PRO, browserTasks: true }
    const panel = await openPanel(context)
    await pairWithTasks(panel)
    const desk = await gateway!.desktop.browser()
    expect(await desk.request('browser.caps')).toEqual({ cdp: true })

    const tab = (await desk.request('tab.create', { url: SHOP })) as { tabId: number }
    await expect.poll(() => context.pages().some((p) => p.url().startsWith(SHOP))).toBe(true)
    const shop = context.pages().find((p) => p.url().startsWith(SHOP))!
    await shop.waitForLoadState()
    const call = (tool: string, args: Record<string, unknown> = {}) =>
      desk.request('page.call', { tabId: tab.tabId, tool, args }) as Promise<{
        text: string
        isError: boolean
      }>

    const snap = await call('browser_snapshot')
    expect(snap.isError).toBe(false)
    expect(snap.text).toContain('- Page Title: Synthetic Outfitters')
    const ref = /textbox "Search products" \[ref=(e\d+)\]/.exec(snap.text)?.[1]
    expect(ref).toBeTruthy()
    expect(await call('browser_type', { target: ref, text: 'trail boots' })).toMatchObject({
      isError: false
    })
    await expect(shop.getByLabel('Search products')).toHaveValue('trail boots')
    await shop.screenshot({ path: 'e2e/screenshots/browser-tasks-page-path.png' })

    expect((await call('browser_navigate', { url: `${SHOP}?again=1` })).isError).toBe(false)
    await expect.poll(() => shop.url()).toContain('again=1')
    await expect(call('browser_navigate', { url: 'chrome://settings' })).rejects.toThrow(
      'Only web pages can be opened.'
    )
    expect((await call('browser_drag')).isError).toBe(true)
  })

  test("the desktop can never reach the user's other tabs", async () => {
    ;({ context, gateway } = await launch('ok', { grantDebugger: true }))
    gateway!.desktop.features = { ...PRO, browserTasks: true }
    const panel = await openPanel(context)
    const mine = await context.newPage()
    await mine.goto(SHOP)
    await pairWithTasks(panel)
    const desk = await gateway!.desktop.browser()

    const theirs = await panel.evaluate(async (url) => {
      const [tab] = await chrome.tabs.query({ url })
      return tab?.id ?? -1
    }, SHOP)
    for (const op of ['cdp.attach', 'cdp.send', 'tab.close', 'page.call'] as const) {
      await expect(
        desk.request(op, {
          tabId: theirs,
          method: 'Runtime.evaluate',
          params: {},
          tool: 'browser_snapshot',
          args: {}
        })
      ).rejects.toThrow('That tab is not part of this task.')
    }
    await expect(desk.request('tab.create', { url: 'chrome://settings' })).rejects.toThrow(
      'Only web pages can be opened.'
    )
    expect(await desk.request('tabs.list')).toEqual([])
  })
})
