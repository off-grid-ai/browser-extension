import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import type { StubGateway } from './fixtures/gateway'
import { PRO } from './fixtures/desktop-bridge'
import { launch, openPanel, pairPanel } from './fixtures/extension'

// Web tasks from Off Grid AI Desktop in this browser (Tasks > Web Use > Default browser),
// end to end in real Chromium: the sealed live socket, the tab fence, and the extension
// answering the desktop's Playwright tools in a real tab. The desktop side is the stub
// gateway speaking the real protocol.

const SHOP = 'http://127.0.0.1:7878/pages/shop.html'
const LOGIN = 'http://127.0.0.1:7878/pages/login.html'

async function pairWithTasks(panel: Page): Promise<void> {
  await pairPanel(panel)
  await panel.getByRole('button', { name: 'Settings' }).click()
  await panel.getByRole('tab', { name: 'Tasks' }).click()
  // Tasks > Web Use > Browser: Default browser, set from here, in the desktop's own setting.
  await panel.getByLabel('Web Use browser').selectOption('default_browser')
}

test.describe('web tasks in this browser', () => {
  let context: BrowserContext
  let gateway: StubGateway | null

  test.afterEach(async () => {
    await context?.close()
    await gateway?.close()
  })

  test('Settings > Tasks asks to pair first, then holds the switch', async () => {
    ;({ context, gateway } = await launch('ok', { grantAllSites: true }))
    gateway!.desktop.features = PRO
    const panel = await openPanel(context)
    await expect(panel.getByRole('tab', { name: 'Tasks' })).toHaveCount(0)
    await pairWithTasks(panel)
    await expect(
      panel.getByRole('switch', { name: 'Let Off Grid AI tasks use this browser' })
    ).toBeVisible()
    // The desktop's own settings: a change is saved there and read back from there.
    await panel.getByLabel('Web Use visual history').selectOption('5')
    await panel.getByRole('tab', { name: 'Desktop' }).click()
    await panel.getByRole('tab', { name: 'Tasks' }).click()
    await expect(panel.getByLabel('Web Use browser')).toHaveValue('default_browser')
    await expect(panel.getByLabel('Web Use visual history')).toHaveValue('5')
    await panel.screenshot({
      path: 'e2e/screenshots/settings-tasks.png',
      fullPage: true,
      animations: 'disabled'
    })
    await expect(panel.getByLabel('Grounding specialist model')).toHaveValue('demo-grounder')

    // Remote: the desktop's saved servers, by name and host only, switched over the link.
    await panel.getByRole('tab', { name: 'Remote' }).click()
    await expect(panel.getByText('Lab server (demo)')).toBeVisible()
    await expect(panel.getByText(/lab\.example\.test/)).toBeVisible()
    await panel.getByRole('switch', { name: 'Use remote server' }).click()
    await expect(panel.getByRole('switch', { name: 'Use remote server' })).toBeChecked()
    await panel.screenshot({
      path: 'e2e/screenshots/settings-remote.png',
      fullPage: true,
      animations: 'disabled'
    })
  })

  test('the desktop opens a tab of its own and drives it with Playwright tools, from the page', async () => {
    ;({ context, gateway } = await launch('ok', { grantAllSites: true }))
    gateway!.desktop.features = PRO
    const panel = await openPanel(context)
    await pairWithTasks(panel)
    const desk = await gateway!.desktop.browser()
    await expect(panel.getByText(/^On\. Web tasks from Off Grid AI Desktop/)).toBeVisible()
    await panel.screenshot({ path: 'e2e/screenshots/browser-tasks-on.png', animations: 'disabled' })
    // Chrome has the debugger: the desktop drives the tab with Playwright over it.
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
    await shop.screenshot({ path: 'e2e/screenshots/browser-tasks-driven-tab.png' })

    expect((await call('browser_navigate', { url: `${SHOP}?again=1` })).isError).toBe(false)
    await expect.poll(() => shop.url()).toContain('again=1')
    await expect(call('browser_navigate', { url: 'chrome://settings' })).rejects.toThrow(
      'Only web pages can be opened.'
    )
    expect((await call('browser_drag')).isError).toBe(true)
  })

  test("each task's tabs sit in a group named for the task, and a tab its page opens joins it", async () => {
    ;({ context, gateway } = await launch('ok', { grantAllSites: true }))
    gateway!.desktop.features = PRO
    const panel = await openPanel(context)
    await pairWithTasks(panel)
    const desk = await gateway!.desktop.browser()
    const [worker] = context.serviceWorkers()
    const groupOf = (tabId: number) =>
      worker!.evaluate(async (id) => {
        const tab = await chrome.tabs.get(id)
        return tab.groupId >= 0 ? (await chrome.tabGroups.get(tab.groupId)).title : null
      }, tabId)
    const tabsIn = (title: string) =>
      worker!.evaluate(async (t) => {
        const [group] = await chrome.tabGroups.query({ title: t })
        return group ? (await chrome.tabs.query({ groupId: group.id })).length : 0
      }, title)

    const task = (await desk.request('tab.create', { url: SHOP, label: 'Find trail boots' })) as {
      tabId: number
    }
    await expect.poll(() => groupOf(task.tabId)).toBe('OGA: Find trail boots')

    // A tab the task's page opens is the same task: it joins that group, not a new one.
    const shop = context.pages().find((p) => p.url().startsWith(SHOP))!
    await shop.waitForLoadState()
    await shop.evaluate((url) => window.open(url, '_blank'), `${SHOP}?child=1`)
    await expect.poll(() => tabsIn('OGA: Find trail boots')).toBe(2)

    // A desktop that sends no label: the site the task opened names the group.
    const unlabelled = (await desk.request('tab.create', { url: SHOP })) as { tabId: number }
    await expect.poll(() => groupOf(unlabelled.tabId)).toBe('OGA: 127.0.0.1')
  })

  test('drives a tab at the desktop pace: no waiting for loads between calls', async () => {
    // OGAD calls the next tool as soon as the last returns. A tab it just opened, or a page a
    // click is navigating away from, is still loading then; the extension must wait for it
    // rather than answer from an empty or half-gone page.
    ;({ context, gateway } = await launch('ok', { grantAllSites: true }))
    gateway!.desktop.features = PRO
    const panel = await openPanel(context)
    await pairWithTasks(panel)
    const desk = await gateway!.desktop.browser()
    // Both pages answer late, like real sites, so each call can land mid-load.
    const tab = (await desk.request('tab.create', { url: `${SHOP}?slow=800` })) as {
      tabId: number
    }
    const call = (tool: string, args: Record<string, unknown> = {}) =>
      desk.request('page.call', { tabId: tab.tabId, tool, args }) as Promise<{
        text: string
        isError: boolean
      }>

    const first = await call('browser_snapshot')
    expect(first.isError).toBe(false)
    expect(first.text).toContain('- Page Title: Synthetic Outfitters')
    const link = /link "Your account" \[ref=(e\d+)\]/.exec(first.text)?.[1]
    expect(link).toBeTruthy()
    expect((await call('browser_click', { target: link })).isError).toBe(false)
    const next = await call('browser_snapshot')
    expect(next.isError).toBe(false)
    expect(next.text).toContain('- Page Title: Synthetic sign in')
  })

  test("the desktop drives a task tab through Chrome's debugger: trusted input, background screenshots, events", async () => {
    ;({ context, gateway } = await launch('ok', { grantAllSites: true }))
    gateway!.desktop.features = PRO
    const panel = await openPanel(context)
    await pairWithTasks(panel)
    const desk = await gateway!.desktop.browser()
    const tab = (await desk.request('tab.create', { url: SHOP })) as { tabId: number }
    await expect.poll(() => context.pages().some((p) => p.url().startsWith(SHOP))).toBe(true)
    const shop = context.pages().find((p) => p.url().startsWith(SHOP))!
    await shop.waitForLoadState()
    const cdp = (method: string, params: Record<string, unknown> = {}) =>
      desk.request('cdp.send', { tabId: tab.tabId, method, params })
    const value = async (expression: string): Promise<unknown> =>
      (
        (await cdp('Runtime.evaluate', { expression, returnByValue: true })) as {
          result: { value: unknown }
        }
      ).result.value

    await desk.request('cdp.attach', { tabId: tab.tabId })
    expect(await value('document.title')).toBe('Synthetic Outfitters')

    // A real click: the page sees a trusted event, as it would from the user's own mouse.
    await value(
      `document.querySelector('button[type=submit]').addEventListener('click', (e) => {
        e.preventDefault(); window.__trusted = e.isTrusted }, { once: true }); true`
    )
    const box = (await value(
      `(() => { const r = document.querySelector('button[type=submit]').getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`
    )) as { x: number; y: number }
    for (const type of ['mousePressed', 'mouseReleased']) {
      await cdp('Input.dispatchMouseEvent', { type, ...box, button: 'left', clickCount: 1 })
    }
    expect(await value('window.__trusted')).toBe(true)

    // Real typing into the search box.
    await value(`document.querySelector('input[name=q]').focus(); true`)
    await cdp('Input.insertText', { text: 'trail boots' })
    await expect(shop.getByLabel('Search products')).toHaveValue('trail boots')

    // A screenshot while the user looks at another tab.
    await panel.bringToFront()
    const shot = (await cdp('Page.captureScreenshot', { format: 'png' })) as { data: string }
    expect(Buffer.from(shot.data, 'base64').subarray(1, 4).toString()).toBe('PNG')

    // The page's own events reach the desktop.
    await cdp('Page.enable')
    await cdp('Page.reload')
    await expect
      .poll(() =>
        desk.events.some(
          (e) =>
            e.event === 'cdp.event' &&
            e.tabId === tab.tabId &&
            e.data.method === 'Page.loadEventFired'
        )
      )
      .toBe(true)

    // A frame from another site gets its own session, and the desktop works inside it.
    await cdp('Target.setAutoAttach', {
      autoAttach: true,
      waitForDebuggerOnStart: false,
      flatten: true
    })
    await value(
      `new Promise((done) => { const f = document.createElement('iframe');
        f.src = 'http://localhost:7878/pages/login.html'; f.onload = () => done(true);
        document.body.appendChild(f) })`
    )
    let frameSession = ''
    await expect
      .poll(() => {
        const attached = desk.events.find(
          (e) => e.event === 'cdp.event' && e.data.method === 'Target.attachedToTarget'
        )
        frameSession =
          (attached?.data.params as { sessionId?: string } | undefined)?.sessionId ?? ''
        return frameSession
      })
      .not.toBe('')
    const inFrame = (await desk.request('cdp.send', {
      tabId: tab.tabId,
      sessionId: frameSession,
      method: 'Runtime.evaluate',
      params: { expression: 'location.href', returnByValue: true }
    })) as { result: { value: string } }
    expect(inFrame.result.value).toBe('http://localhost:7878/pages/login.html')

    // A file goes into a file input, as a user's own choice would.
    const upload = join(mkdtempSync(join(tmpdir(), 'offgrid-upload-')), 'notes.txt')
    writeFileSync(upload, 'synthetic notes')
    await value(
      `(() => { const i = document.createElement('input'); i.type = 'file'; i.id = 'upload';
        document.body.appendChild(i); return true })()`
    )
    // Playwright finds the input as a remote object; DOM.querySelector is not on the allow-list.
    const input = (await cdp('Runtime.evaluate', {
      expression: "document.querySelector('#upload')"
    })) as { result: { objectId: string } }
    await cdp('DOM.setFileInputFiles', { objectId: input.result.objectId, files: [upload] })
    expect(await value(`document.querySelector('#upload').files[0].name`)).toBe('notes.txt')

    await desk.request('cdp.detach', { tabId: tab.tabId })
    await expect(cdp('Runtime.evaluate', { expression: '1' })).rejects.toThrow('not attached')
  })

  test("a task works in a background tab: the person's tab stays in front and clicks stay quick", async () => {
    ;({ context, gateway } = await launch('ok', { grantAllSites: true, realBackground: true }))
    gateway!.desktop.features = PRO
    const panel = await openPanel(context)
    await pairWithTasks(panel)
    const id = new URL(panel.url()).host
    const worker = context.serviceWorkers().find((w) => w.url().includes(`${id}/background.js`))!
    const inFront = () =>
      worker.evaluate(async () => {
        const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
        return tab?.url ?? ''
      })

    // The person is working in their own tab, typing.
    const mine = await context.newPage()
    await mine.goto(LOGIN)
    await mine.bringToFront()
    const typing = mine.getByLabel('Username')
    await typing.click()
    expect(await inFront()).toBe(LOGIN)

    const desk = await gateway!.desktop.browser()
    const tab = (await desk.request('tab.create', { url: SHOP })) as { tabId: number }
    const cdp = (method: string, params: Record<string, unknown> = {}) =>
      desk.request('cdp.send', { tabId: tab.tabId, method, params })
    const value = async (expression: string): Promise<unknown> =>
      (
        (await cdp('Runtime.evaluate', {
          expression,
          returnByValue: true,
          awaitPromise: true
        })) as {
          result: { value: unknown }
        }
      ).result.value
    await desk.request('cdp.attach', { tabId: tab.tabId })
    await expect.poll(() => value('document.readyState')).toBe('complete')

    const timings: Record<string, number> = {}
    /** A real click on the page's submit button, timed from the first event to the last. */
    const click = async (name: string): Promise<void> => {
      const box = (await value(
        `(() => { const b = document.querySelector('button'); b.addEventListener('click',
          (e) => { e.preventDefault(); window.__clicked = (window.__clicked || 0) + 1 });
          const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`
      )) as { x: number; y: number }
      const started = Date.now()
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
        await cdp('Input.dispatchMouseEvent', { type, ...box, button: 'left', clickCount: 1 })
      }
      timings[name] = Date.now() - started
      expect(await value('window.__clicked')).toBe(1)
    }
    /** What the task's page believes: shown, focused, and drawing frames. */
    const pageState = () =>
      value(`new Promise((done) => requestAnimationFrame(() => done({
        visibility: document.visibilityState, focused: document.hasFocus() })))`)

    // While the person keeps typing in their own tab.
    const typed = typing.pressSequentially('sam@offgrid.test', { delay: 40 })
    expect(await pageState()).toEqual({ visibility: 'visible', focused: true })
    await click('click on the first site')
    // Across sites: 127.0.0.1 to localhost starts a new renderer.
    await cdp('Page.navigate', { url: 'http://localhost:7878/pages/login.html' })
    await expect
      .poll(() => value('location.host + document.readyState'))
      .toBe('localhost:7878complete')
    expect(await pageState()).toEqual({ visibility: 'visible', focused: true })
    await click('click after a cross-site navigation')
    // A Desktop that asks for the tab in front is answered without it.
    await cdp('Page.bringToFront')
    await typed
    await expect(typing).toHaveValue('sam@offgrid.test')
    expect(await inFront()).toBe(LOGIN)
    const shot = (await cdp('Page.captureScreenshot', { format: 'png' })) as { data: string }
    expect(Buffer.from(shot.data, 'base64').subarray(1, 4).toString()).toBe('PNG')

    console.warn(`[background task] ${JSON.stringify(timings)}`)
    for (const ms of Object.values(timings)) {
      expect(ms).toBeLessThan(1500)
    }
  })

  test("the desktop can never reach the user's other tabs", async () => {
    ;({ context, gateway } = await launch('ok', { grantAllSites: true }))
    gateway!.desktop.features = PRO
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
    // Nor take one over: only the tab a chat offered for its own task.
    await expect(desk.request('tab.adopt', { tabId: theirs })).rejects.toThrow(
      'That tab was not offered for this task.'
    )
    expect(await desk.request('tabs.list')).toEqual([])
  })
})
