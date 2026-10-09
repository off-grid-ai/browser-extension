import { WORKING_BANNER } from '../src/shared/agent/pointer'
import { test, expect, type BrowserContext } from '@playwright/test'
import type { StubGateway } from './fixtures/gateway'
import { extensionId, launch, pageWithPanel, send } from './fixtures/extension'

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

  test('reads the page, types into the search box, submits, and reports back', async () => {
    ;({ context, gateway } = await launch('agent'))
    const shop = await context.newPage()
    await shop.goto('http://127.0.0.1:7878/pages/shop.html')

    const id = await extensionId(context)
    const [worker] = context.serviceWorkers()
    const panelPromise = context.waitForEvent('page')
    await worker?.evaluate(
      (url) => chrome.windows.create({ url, type: 'popup', width: 400, height: 700 }),
      `chrome-extension://${id}/src/sidepanel/index.html`
    )
    const panel = await panelPromise
    await panel.waitForLoadState()

    // Agent is on by default once the model calls tools.

    await expect(panel.getByRole('button', { name: 'Remove Agent' })).toBeVisible()
    await expect(panel.getByRole('textbox', { name: 'Message' })).toHaveAttribute(
      'placeholder',
      'What should I do on this page?'
    )
    await send(panel, 'Search this store for boots')

    await expect(panel.getByText('Searched for boots: 3 results')).toBeVisible()
    // Settled work folds under how it ended, as the desktop's rows do; it opens on a click.
    const work = panel.getByRole('button', { name: 'Work done' })
    await expect(work).toHaveAttribute('aria-expanded', 'false')
    await work.click()
    const steps = panel.getByRole('list', { name: 'Tool calls' })
    // First, who runs it and why; then the page is read, then the model's own steps.
    await expect(steps.getByRole('listitem')).toHaveCount(5)
    await expect(steps.getByRole('listitem').first()).toContainText('Running in this browser')
    await expect(steps.getByRole('listitem').first()).toContainText(
      'Off Grid AI Desktop is not paired.'
    )
    await expect(steps.getByRole('listitem').nth(1)).toContainText('Reading the page')
    const first = JSON.parse(gateway?.chatBodies()[0] ?? '{}') as {
      messages: Array<{ role: string; content: string }>
    }
    expect(first.messages.at(-1)?.content).toContain('<page-content>')
    await expect(steps).toContainText('Typing into "Search products"')
    await panel.setViewportSize({ width: 400, height: 700 })
    await panel.screenshot({ path: 'e2e/screenshots/agent-steps.png' })

    // The page really changed.
    await expect(shop.getByText('Results for boots')).toBeVisible()
    await shop.screenshot({ path: 'e2e/screenshots/agent-shop-result.png' })

    // The page text went to the model fenced as untrusted content.
    const second = JSON.parse(gateway?.chatBodies()[1] ?? '{}') as {
      messages: Array<{ role: string; content: string }>
    }
    expect(second.messages.find((m) => m.role === 'tool')?.content).toMatch(/^<page-content>/)
  })
  test('Resend with the Agent chip on runs as the agent, not as a chat', async () => {
    // Reported: with Agent selected, Resend and Edit answered from the page as a plain chat.
    ;({ context, gateway } = await launch('agent'))
    // The shared fixture waits for the worker's APIs before opening the panel.
    const { panel } = await pageWithPanel(context, 'http://127.0.0.1:7878/pages/shop.html')
    // Agent is on by default once the model calls tools.
    await expect(panel.getByRole('button', { name: 'Remove Agent' })).toBeVisible()
    await send(panel, 'Search this store for boots')
    await expect(panel.getByText('Searched for boots: 3 results')).toBeVisible()
    const before = gateway?.chatBodies().length ?? 0

    await panel.getByRole('button', { name: 'Message actions' }).first().click()
    await panel.getByRole('menuitem', { name: 'Resend' }).click()
    await expect.poll(() => (gateway?.chatBodies().length ?? 0) > before).toBe(true)
    const resent = JSON.parse(gateway?.chatBodies()[before] ?? '{}') as { tools?: unknown[] }
    expect(resent.tools?.length).toBeGreaterThan(0)
    await expect(panel.getByLabel('You')).toHaveCount(1)
  })

  test('keeps working in the tab it started on when the user switches tabs', async () => {
    // Reported: "I start the task and navigate to other tabs, you need to handle that".
    ;({ context, gateway } = await launch('agent'))
    const { page: shop, panel } = await pageWithPanel(
      context,
      'http://127.0.0.1:7878/pages/shop.html'
    )
    gateway!.pace.agentDelayMs = 800
    // Agent is on by default once the model calls tools.
    await expect(panel.getByRole('button', { name: 'Remove Agent' })).toBeVisible()
    await send(panel, 'Search this store for boots')

    // While live the rows are open under "Working".
    await expect(panel.getByRole('button', { name: 'Working' })).toHaveAttribute(
      'aria-expanded',
      'true'
    )
    await expect(panel.getByRole('list', { name: 'Tool calls' })).toBeVisible()
    // Mid-run, the user opens another site and looks at it.
    await expect.poll(() => gateway?.chatBodies().length).toBeGreaterThan(0)
    const other = await context.newPage()
    await other.goto('http://127.0.0.1:7878/pages/login.html')
    await other.bringToFront()

    // The run's answer is in the first tab's chat.
    await expect(shop.getByText('Results for boots')).toBeVisible({ timeout: 20_000 })
    await shop.bringToFront()
    await expect(panel.getByText('Searched for boots: 3 results')).toBeVisible({ timeout: 20_000 })
    await expect(other).toHaveURL(/login\.html$/)
    await expect(other.getByText('Results for boots')).toHaveCount(0)
  })

  test('each tab has its own chat, and a run keeps going in its tab while another is shown', async () => {
    // Reported: "GPT does this thing where each tab gets a new chat. We should do the same."
    ;({ context, gateway } = await launch('agent'))
    const { page: shop, panel } = await pageWithPanel(
      context,
      'http://127.0.0.1:7878/pages/shop.html'
    )
    gateway!.pace.agentDelayMs = 800
    // Agent is on by default once the model calls tools.
    await expect(panel.getByRole('button', { name: 'Remove Agent' })).toBeVisible()
    await send(panel, 'Search this store for boots')
    await expect.poll(() => gateway?.chatBodies().length).toBeGreaterThan(0)

    // Another tab: a fresh chat, with the run nowhere in it.
    const other = await context.newPage()
    await other.goto('http://127.0.0.1:7878/pages/login.html')
    await other.bringToFront()
    await expect(panel.getByText('Search this store for boots')).toHaveCount(0)
    await expect(panel.getByRole('textbox', { name: 'Message' })).toBeEnabled()
    await panel.screenshot({ path: 'e2e/screenshots/tab-chats-other-tab.png' })

    // Back on the first tab: its run finished while the user was away, in its own chat.
    await shop.bringToFront()
    await expect(panel.getByText('Search this store for boots')).toBeVisible()
    await expect(panel.getByText('Searched for boots: 3 results')).toBeVisible({ timeout: 20_000 })
    await expect(shop.getByText('Results for boots')).toBeVisible()
    await panel.screenshot({ path: 'e2e/screenshots/tab-chats-back.png' })
  })

  test('from a new tab it opens the site in that same tab, and searches there', async () => {
    // Reported: "go to x.com and search" from a new tab, and the agent did not act like it was
    // in the browser. ChatGPT's panel opens the site in the tab the user is on; so does this.
    ;({ context, gateway } = await launch('agent'))
    const { page: blank, panel } = await pageWithPanel(context, 'about:blank')
    // Agent is on by default once the model calls tools.
    await expect(panel.getByRole('button', { name: 'Remove Agent' })).toBeVisible()
    const before = context.pages().length
    await send(panel, 'Go to the shop and search for boots')

    await expect(panel.getByText('Searched for boots: 3 results')).toBeVisible({ timeout: 20_000 })
    await expect(blank).toHaveURL(/\/pages\/shop\.html/)
    await expect(blank.getByText('Results for boots')).toBeVisible()
    expect(context.pages().length).toBe(before)
    // The model heard where it stood, and was not offered the desktop's browser task.
    const first = JSON.parse(gateway?.chatBodies()[0] ?? '{}') as {
      messages: Array<{ role: string; content: string }>
      tools?: Array<{ function: { name: string } }>
    }
    expect(first.messages.at(-1)?.content).toContain("The user's tab cannot be read")
    expect((first.tools ?? []).map((t) => t.function.name)).not.toContain('web_use')
    await panel.getByRole('button', { name: 'Work done' }).click()
    await panel.screenshot({ path: 'e2e/screenshots/agent-from-new-tab.png' })
  })

  test('shows its pointer on the page while it works, and takes it away after', async () => {
    // Asked for: "the same web_use type cursor movement, so people can see what is happening".
    ;({ context, gateway } = await launch('agent'))
    const { page: shop, panel } = await pageWithPanel(
      context,
      'http://127.0.0.1:7878/pages/shop.html'
    )
    gateway!.pace.agentDelayMs = 1200
    // Agent is on by default once the model calls tools.
    await expect(panel.getByRole('button', { name: 'Remove Agent' })).toBeVisible()
    await send(panel, 'Search this store for boots')

    // From the first read of the page, before any click or typing, as the desktop shows it.
    const pointer = shop.locator('offgrid-agent-pointer')
    await expect(pointer).toHaveCount(1, { timeout: 20_000 })
    await expect(shop.getByLabel('Search products')).toHaveValue('')
    // With a bar across the top saying so, as ChatGPT's agent shows one.
    // Read from the browser's accessibility tree: the bar sits in a closed shadow root, which
    // page scripts (and so Playwright locators) cannot reach.
    const cdp = await context.newCDPSession(shop)
    const announced = async () => {
      const { nodes } = (await cdp.send('Accessibility.getFullAXTree')) as {
        nodes: Array<{ name?: { value?: unknown } }>
      }
      return nodes.some((n) => String(n.name?.value ?? '').includes(WORKING_BANNER))
    }
    await expect.poll(announced).toBe(true)
    await shop.bringToFront()
    await shop.screenshot({ path: 'e2e/screenshots/agent-pointer-start.png' })
    // Then it goes to the search box and types there.
    await expect(shop.getByLabel('Search products')).toHaveValue('boots', { timeout: 20_000 })
    await expect(pointer).toHaveCount(1)
    await shop.bringToFront()
    await shop.screenshot({ path: 'e2e/screenshots/agent-pointer.png' })

    await expect(panel.getByText('Searched for boots: 3 results')).toBeVisible({ timeout: 20_000 })
    await expect(pointer).toHaveCount(0)
    expect(await announced()).toBe(false)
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
    await panel.getByRole('button', { name: 'Settings' }).click()
    await panel.getByRole('tab', { name: 'Desktop' }).click()
    await panel.getByRole('button', { name: 'Pair with desktop' }).click()
    await expect(panel.getByText('Paired', { exact: true })).toBeVisible()
    await panel.getByRole('button', { name: 'Back' }).click()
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

    await expect(panel.getByText('The first result is Trail boots.')).toBeVisible({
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
    // The model decided, as in OGAD's chat: offered web_use, it chose it, then answered from
    // what the desktop reported (a next-step request aside).
    const asked = (gateway?.chatBodies() ?? []).filter(
      (b) => !b.includes('You suggest the next thing')
    )
    expect(asked).toHaveLength(2)
    expect(asked[0]).toContain('"name":"web_use"')
    expect(asked[1]).toContain('"tool_call_id":"call-web_use"')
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

  test('calls a desktop tool once paired, alongside the browser tools', async () => {
    // Without all-sites access the desktop cannot work in this browser's tabs, so the run is
    // the extension's own, and the desktop's tools join it.
    ;({ context, gateway } = await launch('agent'))
    const { panel } = await pageWithPanel(context, 'http://127.0.0.1:7878/pages/shop.html')
    await panel.getByRole('button', { name: 'Settings' }).click()
    await panel.getByRole('tab', { name: 'Desktop' }).click()
    await panel.getByRole('button', { name: 'Pair with desktop' }).click()
    await expect(panel.getByText('Paired', { exact: true })).toBeVisible()
    await panel.getByRole('button', { name: 'Back' }).click()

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
