import { createServer } from 'node:net'
import { test, expect, type BrowserContext } from '@playwright/test'
import { startStubGateway, type StubGateway } from './fixtures/gateway'
import {
  launch,
  openPairedPanel as openPanel,
  openPanel as openSetup,
  send
} from './fixtures/extension'

// Drives the side panel page from the BUILT extension against the stub gateway. This is the
// one check the unit suite cannot give: the real worker, the real port, the real manifest.
//
// The panel HTML is opened directly as an extension page rather than through Chrome's side
// panel chrome. Playwright cannot click browser UI, and what matters here is the panel's
// own behaviour: does it connect a port, stream deltas, and render failures.

test.describe('side panel chat', () => {
  let context: BrowserContext
  let gateway: StubGateway | null

  test.afterEach(async () => {
    await context?.close()
    await gateway?.close()
  })

  test('the toolbar icon opens the panel, with no popup in between', async () => {
    ;({ context, gateway } = await launch('ok'))
    await openPanel(context)
    const [worker] = context.serviceWorkers()
    const behavior = await worker?.evaluate(() => chrome.sidePanel.getPanelBehavior())
    expect(behavior).toEqual({ openPanelOnActionClick: true })
  })

  test('streams a reply from the gateway', async () => {
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)

    // The model picker uses sealed Desktop inventory and settings.
    await expect(page.getByRole('button', { name: /^Model: / })).toBeVisible()
    // No status label in the header: the model picker is the sign the desktop answered.
    await expect(
      page
        .locator('header')
        .first()
        .getByText(/^Local$/i)
    ).toHaveCount(0)

    await send(page, 'Say hello')

    await expect(page.getByText('Hello from the stub')).toBeVisible()
    await expect(page.getByLabel('You')).toBeVisible()
    // Answers carry the desktop's "..." menu once they settle.
    await page.getByRole('button', { name: 'Message actions' }).last().click()
    await expect(page.getByRole('menuitem', { name: 'Copy' })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Regenerate' })).toBeVisible()
    await page.getByRole('button', { name: 'Close menu' }).click()
    await page.screenshot({ path: 'e2e/screenshots/sidepanel-streamed-reply.png' })
  })

  test('Regenerate keeps the earlier answer as a version to step back to', async () => {
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await expect(page.getByRole('button', { name: /^Model: / })).toBeVisible()

    await send(page, 'Say hello')
    await expect(page.getByText('Hello from the stub')).toBeVisible()
    await page.getByRole('button', { name: 'Message actions' }).last().click()
    await page.getByRole('menuitem', { name: 'Regenerate' }).click()

    await expect(page.getByText('2/2')).toBeVisible()
    await page.getByRole('button', { name: 'Previous answer' }).click()
    await expect(page.getByText('1/2')).toBeVisible()
    await expect(page.getByText('Hello from the stub')).toBeVisible()
    expect(gateway?.chatBodies()).toHaveLength(2)
    await page.screenshot({ path: 'e2e/screenshots/sidepanel-answer-versions.png' })
  })

  test('a follow-up uses the selected older answer after a panel reload', async () => {
    ;({ context, gateway } = await launch('versions'))
    const page = await openPanel(context)
    await send(page, 'Keep two answers')
    await expect(page.getByText('Answer version 1.', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Message actions' }).last().click()
    await page.getByRole('menuitem', { name: 'Regenerate' }).click()
    await expect(page.getByText('Answer version 2.', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Previous answer' }).click()
    await expect(page.getByText('1/2', { exact: true })).toBeVisible()
    await page.reload()
    await expect(page.getByText('Answer version 1.', { exact: true })).toBeVisible()
    await send(page, 'Continue from the selected answer')
    await expect(page.getByText('Answer version 3.', { exact: true })).toBeVisible()
    await expect.poll(() => gateway?.chatBodies().length).toBe(3)
    const messages = (JSON.parse(gateway!.chatBodies()[2]!) as { messages: unknown[] }).messages
    expect(messages).toContainEqual({ role: 'assistant', content: 'Answer version 1.' })
    expect(messages).not.toContainEqual({ role: 'assistant', content: 'Answer version 2.' })
  })

  test('Regenerate works on an earlier answer and drops what came after it', async () => {
    // The desktop offers Regenerate on every answer, not just the last.
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await expect(page.getByRole('button', { name: /^Model: / })).toBeVisible()
    await send(page, 'First question')
    await expect(page.getByText('Hello from the stub')).toBeVisible()
    await send(page, 'Second question')
    await expect(page.getByLabel('Off Grid', { exact: true })).toHaveCount(2)

    const answers = page.getByLabel('Off Grid', { exact: true })
    await answers.first().getByRole('button', { name: 'Message actions' }).click()
    await page.getByRole('menuitem', { name: 'Regenerate' }).click()

    await expect(page.getByLabel('You')).toHaveCount(1)
    await expect(answers).toHaveCount(1)
    await expect(page.getByText('2/2')).toBeVisible()
    const last = JSON.parse(gateway?.chatBodies().at(-1) ?? '{}') as { messages: unknown[] }
    expect(JSON.stringify(last.messages)).not.toContain('Second question')
  })

  test('scrolled up, the chat stays put and offers Scroll to latest message', async () => {
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await page.setViewportSize({ width: 400, height: 500 })
    await expect(page.getByRole('button', { name: /^Model: / })).toBeVisible()
    for (let n = 1; n <= 6; n++) {
      await send(page, `Question ${n}`)
      await expect(page.getByLabel('Off Grid', { exact: true })).toHaveCount(n)
    }
    const area = page.locator('[data-scroll-area]')
    await area.evaluate((el) => el.scrollTo({ top: 0 }))
    const latest = page.getByRole('button', { name: 'Scroll to latest message' })
    await expect(latest).toBeVisible()
    await latest.click()
    await expect(latest).toHaveCount(0)
    await expect
      .poll(() => area.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight))
      .toBeLessThan(80)
  })

  test('Edit changes the message in place and asks again from it', async () => {
    // Reported: Edit sent a new message at the end instead of editing the old one.
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await expect(page.getByRole('button', { name: /^Model: / })).toBeVisible()
    await send(page, 'First question')
    await expect(page.getByText('Hello from the stub')).toBeVisible()
    await send(page, 'Second question')
    await expect(page.getByLabel('Off Grid', { exact: true })).toHaveCount(2)

    await page.getByRole('button', { name: 'Message actions' }).first().click()
    // Escape leaves the message as it was.
    await page.getByRole('menuitem', { name: 'Edit' }).click()
    await page.getByRole('textbox', { name: 'Edit message' }).press('Escape')
    await expect(page.getByRole('textbox', { name: 'Edit message' })).toHaveCount(0)
    await expect(page.getByLabel('You')).toHaveCount(2)

    // Enter saves and sends, as on the desktop.
    await page.getByRole('button', { name: 'Message actions' }).first().click()
    await page.getByRole('menuitem', { name: 'Edit' }).click()
    await expect(page.getByRole('button', { name: 'Save & submit' })).toBeVisible()
    await page.getByRole('textbox', { name: 'Edit message' }).fill('Edited question')
    await page.getByRole('textbox', { name: 'Edit message' }).press('Enter')

    // Everything after the edited message is gone; one exchange, asked as edited.
    await expect(page.getByLabel('You')).toHaveCount(1)
    await expect(page.getByLabel('You')).toHaveText('Edited question')
    await expect(page.getByLabel('Off Grid', { exact: true })).toHaveCount(1)
    await expect(page.getByText('Hello from the stub')).toBeVisible()
    const last = JSON.parse(gateway?.chatBodies().at(-1) ?? '{}') as {
      messages: Array<{ role: string; content: unknown }>
    }
    expect(JSON.stringify(last.messages)).not.toContain('Second question')
  })

  test('Resend asks that message again in place, not as a copy at the end', async () => {
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await expect(page.getByRole('button', { name: /^Model: / })).toBeVisible()
    await send(page, 'Only question')
    await expect(page.getByText('Hello from the stub')).toBeVisible()
    await page.getByRole('button', { name: 'Message actions' }).first().click()
    await page.getByRole('menuitem', { name: 'Resend' }).click()
    await expect.poll(() => gateway?.chatBodies().length).toBe(2)
    await expect(page.getByLabel('You')).toHaveCount(1)
    await expect(page.getByLabel('Off Grid', { exact: true })).toHaveCount(1)
  })

  test('while an answer runs, Resend and Edit show greyed until it finishes', async () => {
    ;({ context, gateway } = await launch('ok'))
    if (gateway) {
      gateway.pace.chatDelayMs = 4000
    }
    const page = await openPanel(context)
    await expect(page.getByRole('button', { name: /^Model: / })).toBeVisible()
    await send(page, 'Slow question')
    await page.getByRole('button', { name: 'Message actions' }).first().click()
    const resend = page.getByRole('menuitem', { name: /^Resend/ })
    await expect(resend).toBeDisabled()
    await expect(resend).toContainText('When the answer finishes')
    await expect(page.getByRole('menuitem', { name: /^Edit/ })).toBeDisabled()
  })

  test('Generation details are off by default, and a setting turns them on', async () => {
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await expect(page.getByRole('button', { name: /^Model: / })).toBeVisible()
    await send(page, 'Hello')
    await expect(page.getByText('Hello from the stub')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Generation details' })).toHaveCount(0)

    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByRole('tab', { name: 'General' }).click()
    await page.getByRole('switch', { name: 'Show generation details' }).click()
    await page.getByRole('button', { name: 'Back' }).click()
    await page.getByRole('button', { name: 'Generation details' }).click()
    await expect(page.getByText(/42\.5/)).toBeVisible()
  })

  test("the last answer's menu opens upward, inside the chat, not cut off", async () => {
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await expect(page.getByRole('button', { name: /^Model: / })).toBeVisible()
    await send(page, 'Say hello')
    await expect(page.getByText('Hello from the stub')).toBeVisible()
    await page.getByRole('button', { name: 'Message actions' }).last().click()
    const menu = page.getByRole('menu', { name: 'Message actions' })
    const area = page.locator('[data-scroll-area]')
    const [m, a] = [await menu.boundingBox(), await area.boundingBox()]
    expect(m && a && m.y + m.height <= a.y + a.height + 1).toBe(true)
    expect(m && a && m.x + m.width <= a.x + a.width + 1).toBe(true)
  })

  test('every chat carries the desktop Text settings: budget, Max output, sampling, prompt', async () => {
    // The desktop's gateway forwards requests as sent; its own chat sends these, so must we.
    ;({ context, gateway } = await launch('ok'))
    Object.assign(gateway!.management.settings, {
      reasoningBudget: 512,
      maxTokens: 1024,
      temperature: 0.3,
      systemPrompt: 'Answer in French.'
    })
    const page = await openPanel(context)
    await expect(page.getByRole('button', { name: /^Model: / })).toBeVisible()
    await send(page, 'Say hello')
    await expect(page.getByText('Hello from the stub')).toBeVisible()
    const body = JSON.parse(gateway!.chatBodies().at(-1) ?? '{}') as Record<string, unknown> & {
      messages: { role: string; content: string }[]
    }
    expect(body).toMatchObject({
      reasoning_budget_tokens: 512,
      max_tokens: 1024,
      temperature: 0.3,
      top_k: 40
    })
    expect(body.messages[0]?.content).toContain('Answer in French.')
  })

  test('renders the user turn immediately, before any token arrives', async () => {
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await expect(page.getByRole('button', { name: /^Model: / })).toBeVisible()

    await send(page, 'a question')
    // The prompt must be on screen as its own turn — not swallowed until the reply lands.
    await expect(page.getByText('a question')).toBeVisible()
  })

  test('keeps partial text and explains when the stream is cut', async () => {
    // The desktop app quitting mid-generation. The user must keep what arrived AND be told
    // why it stopped, rather than being left with a truncated answer that looks complete.
    ;({ context, gateway } = await launch('truncated'))
    const page = await openPanel(context)
    await expect(page.getByRole('button', { name: /^Model: / })).toBeVisible()

    await send(page, 'Say hello')

    await expect(page.getByText('Hello from the stub')).toBeVisible()
    await expect(
      page.getByText(/dropped mid-response|connection to Off Grid AI Desktop/i)
    ).toBeVisible()
    await page.screenshot({ path: 'e2e/screenshots/sidepanel-stream-interrupted.png' })

    // Retry sits beside the error and asks the question again, in place.
    const before = gateway?.chatBodies().length ?? 0
    await page.getByRole('button', { name: 'Retry' }).click()
    await expect.poll(() => gateway?.chatBodies().length).toBe(before + 1)
    await expect(page.getByLabel('You')).toHaveCount(1)
  })

  test('recovers the good tokens from a stream containing a malformed frame', async () => {
    // One bad SSE frame must not discard the tokens that arrived alongside it — the bug the
    // consumeChunk unit test pins, verified here end to end through the real worker.
    ;({ context, gateway } = await launch('malformed'))
    const page = await openPanel(context)
    await expect(page.getByRole('button', { name: /^Model: / })).toBeVisible()

    await send(page, 'Say hello')
    await expect(page.getByText('Hello from the stub')).toBeVisible()
  })

  test('reports the desktop app as offline when nothing is listening', async () => {
    ;({ context, gateway } = await launch(null, { grantAllSites: true }))
    const reservation = createServer()
    await new Promise<void>((resolve) => reservation.listen(0, '127.0.0.1', resolve))
    const address = reservation.address()
    if (!address || typeof address === 'string') throw new Error('No loopback port allocated')
    await new Promise<void>((resolve) => reservation.close(() => resolve()))
    const page = await openSetup(context)
    await page.getByRole('tab', { name: 'General' }).click()
    await page.getByLabel('Desktop address').fill(`http://127.0.0.1:${address.port}/v1`)
    await page.getByRole('button', { name: 'Save address' }).click()
    await expect(
      page.getByText('Address saved. Open Desktop settings to check the link or pair.')
    ).toBeVisible()
    await page.getByRole('tab', { name: 'Desktop' }).click()

    await expect(page.getByText(/check the desktop address in General settings/)).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Message' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Retry', exact: true })).toBeVisible()
    await page.screenshot({ path: 'e2e/screenshots/sidepanel-offline.png' })
  })

  test('says no model is active and leads to Models when the gateway has none', async () => {
    ;({ context, gateway } = await launch('no-model'))
    const page = await openPanel(context)

    await expect(page.getByText(/No model is active/i)).toBeVisible()
    // Not "offline": the desktop answered. The step is in this panel.
    await expect(page.getByRole('heading', { name: 'Start Off Grid AI Desktop' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Choose model', exact: true }).click()
    await expect(page.getByRole('tablist', { name: 'Model kind' })).toBeVisible()
  })

  test('asks without the page, quietly, when no page can be read', async () => {
    // The page goes with a question automatically when it can be read. The panel here is an
    // extension page with nothing to read, so a typed question is an ordinary turn: no
    // notice, no Page chip, and the stub still answers. (A starter card that is ABOUT the
    // page explains itself instead; see the starter-card test.)
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await expect(page.getByRole('button', { name: /^Model: / })).toBeVisible()

    await send(page, 'What is on this page?')
    await expect(page.getByText('Hello from the stub')).toBeVisible()
    await expect(page.getByRole('status')).toHaveCount(0)
    await expect(page.getByLabel('You')).not.toContainText('Page')
    await page.screenshot({ path: 'e2e/screenshots/sidepanel-page-text-denied.png' })
  })

  test('offers the screenshot control even when the gateway does not advertise vision', async () => {
    // The gateway UNDER-reports vision: tagLlmEntry derives `kind` from a `capabilities`
    // array llama-server does not send, so a genuinely multimodal model (gemma-4-E4B with
    // its mmproj on disk) arrives tagged 'chat'. A strict gate hid the feature from a user
    // whose setup supported it, which is the reported bug. Offer it; let the gateway's
    // precise 'no vision projector' error explain a real failure.
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await expect(page.getByRole('button', { name: /^Model: / })).toBeVisible()

    await page.getByRole('button', { name: 'Remove Agent' }).click()
    await page.getByRole('button', { name: 'Add' }).click()
    await expect(page.getByRole('menuitem', { name: 'Attach screenshot' })).toBeVisible()
    await page.screenshot({ path: 'e2e/screenshots/sidepanel-screenshot-offered.png' })
  })

  test('marks a model the gateway DOES advertise as vision', async () => {
    // A positive signal is still worth showing when we have one.
    ;({ context, gateway } = await launch('vision'))
    const page = await openPanel(context)
    await expect(page.getByRole('button', { name: /^Model: stub-vision/ })).toBeVisible()

    await expect(page.getByRole('button', { name: /^Model: / })).toContainText('vision')
    await page.getByRole('button', { name: 'Remove Agent' }).click()
    await page.getByRole('button', { name: 'Add' }).click()
    await expect(page.getByRole('menuitem', { name: 'Attach screenshot' })).toBeVisible()
    await page.screenshot({ path: 'e2e/screenshots/sidepanel-vision-model.png' })
  })

  test('explains clearly when the model really has no vision projector', async () => {
    // The failure path that replaces the old pre-emptive block: a precise, actionable
    // message instead of a raw runtime error.
    ;({ context, gateway } = await launch('no-projector'))
    const page = await openPanel(context)
    await expect(page.getByRole('button', { name: /^Model: / })).toBeVisible()

    await send(page, 'what is on this screen?')
    await expect(page.getByText(/cannot read images/i)).toBeVisible()
    await page.screenshot({ path: 'e2e/screenshots/sidepanel-no-projector.png' })
  })

  test('queues messages while a reply runs, and sends them together when it ends', async () => {
    // Asked for: Enter queues; queued messages have send now and remove; Cmd/Ctrl+Enter sends
    // now; "so that I can send multiple messages together".
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await expect(page.getByRole('button', { name: /^Model: / })).toBeVisible()
    gateway!.pace.chatDelayMs = 2500
    const lastAsked = (n: number) =>
      (
        JSON.parse(gateway?.chatBodies()[n] ?? '{}') as { messages?: Array<{ content: string }> }
      ).messages?.at(-1)?.content
    const box = page.getByRole('textbox', { name: 'Message' })
    const queued = page.getByRole('list', { name: 'Queued messages' })

    await send(page, 'first')
    await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible()
    for (const text of ['second', 'third', 'never mind']) {
      await box.fill(text)
      await box.press('Enter')
    }
    await expect(queued.getByRole('listitem')).toHaveCount(3)
    await queued
      .getByRole('listitem')
      .filter({ hasText: 'never mind' })
      .getByRole('button', { name: 'Remove from queue' })
      .click()
    await expect(queued.getByRole('listitem')).toHaveCount(2)
    await page.screenshot({ path: 'e2e/screenshots/sidepanel-queued.png' })

    // The reply ends: what is queued goes together, as one message.
    await expect.poll(() => gateway?.chatBodies().length, { timeout: 10_000 }).toBe(2)
    expect(lastAsked(1)).toBe('second\n\nthird')
    await expect(queued).toHaveCount(0)

    // Ctrl+Enter (Cmd+Enter on a Mac) sends now: the running reply stops.
    await box.fill('urgent')
    await box.press('Control+Enter')
    await expect.poll(() => gateway?.chatBodies().length, { timeout: 10_000 }).toBe(3)
    expect(lastAsked(2)).toBe('urgent')

    // A queued message's own send-now button does the same for it.
    await box.fill('one more')
    await box.press('Enter')
    await queued
      .getByRole('listitem')
      .filter({ hasText: 'one more' })
      .getByRole('button', { name: /^Send now/ })
      .click()
    await expect.poll(() => gateway?.chatBodies().length, { timeout: 10_000 }).toBe(4)
    expect(lastAsked(3)).toBe('one more')
  })

  test('Stop leaves what is queued waiting', async () => {
    gateway = await startStubGateway('slow', 17882)
    ;({ context } = await launch(null, { grantAllSites: true }))
    await context.route('http://127.0.0.1:7878/**', (route) => route.abort())
    const page = await openSetup(context)
    await page.getByRole('tab', { name: 'General' }).click()
    await page.getByLabel('Desktop address').fill(gateway.url)
    await page.getByRole('button', { name: 'Save address' }).click()
    await expect(
      page.getByText('Address saved. Open Desktop settings to check the link or pair.')
    ).toBeVisible()
    await page.getByRole('tab', { name: 'Desktop' }).click()
    await page.getByRole('button', { name: 'Pair with desktop' }).click()
    await expect(page.getByRole('button', { name: /^Model: / })).toBeVisible()
    await send(page, 'first')
    await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible()
    await expect.poll(() => gateway!.chatBodies().length).toBe(1)
    const box = page.getByRole('textbox', { name: 'Message' })
    await box.fill('later')
    await box.press('Enter')
    await expect(page.getByRole('list', { name: 'Queued messages' })).toContainText('later')
    await page.getByRole('button', { name: 'Stop' }).click()
    await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeVisible()
    await expect(page.getByText('Work stopped', { exact: true })).toBeVisible()
    expect(gateway?.chatBodies()).toHaveLength(1)
    await expect(page.getByRole('list', { name: 'Queued messages' })).toContainText('later')
  })

  test('holds context across turns', async () => {
    // The panel replays the transcript on every request because the MV3 worker is terminated
    // on idle. Asserted by inspecting what the stub actually received.
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await expect(page.getByRole('button', { name: /^Model: / })).toBeVisible()

    await send(page, 'first question')
    await expect(page.getByText('Hello from the stub')).toBeVisible()

    await send(page, 'second question')
    await expect(page.getByText('second question')).toBeVisible()

    // The second request must carry the first exchange. Without this the model answers
    // every turn cold, which is exactly the reported bug.
    // The second request is sent after the turn renders, so wait for it to land.
    await expect.poll(() => gateway?.chatBodies().length).toBe(2)
    const bodies = gateway?.chatBodies() ?? []
    const second = JSON.parse(bodies[1] ?? '{}') as {
      messages: Array<{ role: string; content: string }>
    }
    const roles = second.messages.map((m) => m.role)
    expect(roles).toEqual(['system', 'user', 'assistant', 'user'])
    expect(second.messages[1]?.content).toBe('first question')
    expect(second.messages.at(-1)?.content).toBe('second question')
  })

  test('restores the conversation after the panel is closed and reopened', async () => {
    // Closing the panel destroys the React tree. Without persistence every reopen started
    // from nothing, which is the "no ability to create chats" half that lives in this repo.
    ;({ context, gateway } = await launch('ok'))
    const first = await openPanel(context)
    await expect(first.getByRole('button', { name: /^Model: / })).toBeVisible()

    await send(first, 'remember this')
    await expect(first.getByText('Hello from the stub')).toBeVisible()
    await first.close()

    const second = await openPanel(context)
    await expect(second.getByText('remember this')).toBeVisible()
    await expect(second.getByText('Hello from the stub')).toBeVisible()
    await second.screenshot({ path: 'e2e/screenshots/sidepanel-restored.png' })
  })

  test('New chat starts fresh and keeps the old chat in history', async () => {
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await expect(page.getByRole('button', { name: /^Model: / })).toBeVisible()

    await send(page, 'first topic')
    await expect(page.getByText('Hello from the stub')).toBeVisible()

    await page.getByRole('button', { name: 'New chat' }).click()
    await expect(page.getByText('first topic')).toHaveCount(0)
    await expect(page.getByText('What can I help with?')).toBeVisible()
    // The control hides itself once there is nothing to clear.
    await expect(page.getByRole('button', { name: 'New chat' })).toHaveCount(0)
    await page.screenshot({ path: 'e2e/screenshots/sidepanel-new-chat.png' })

    await send(page, 'second topic')
    await expect(page.getByLabel('You')).toHaveText('second topic')

    // Both chats are listed; opening the first brings its transcript back.
    await page.getByRole('button', { name: 'Chat history' }).click()
    const drawer = page.getByRole('dialog', { name: 'Chat history' })
    await expect(drawer.getByText('Today')).toBeVisible()
    await expect(drawer.getByRole('button', { name: 'first topic', exact: true })).toBeVisible()
    await expect(drawer.getByRole('button', { name: 'second topic', exact: true })).toBeVisible()
    await page.screenshot({ path: 'e2e/screenshots/sidepanel-history.png' })

    await drawer.getByRole('button', { name: 'first topic', exact: true }).click()
    await expect(page.getByLabel('You')).toHaveText('first topic')
  })

  test('searches Desktop and deletes saved chats', async () => {
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await expect(page.getByRole('button', { name: /^Model: / })).toBeVisible()

    await send(page, 'lisbon itinerary')
    await expect(page.getByText('Hello from the stub')).toBeVisible()
    await page.getByRole('button', { name: 'New chat' }).click()
    await send(page, 'regex help')
    await expect(page.getByText('Hello from the stub')).toBeVisible()

    // Desktop search must work after the browser display cache is cleared.
    await expect
      .poll(async () =>
        (await gateway!.desktop.conversations()).some((chat) => chat.title === 'regex help')
      )
      .toBe(true)
    await page.evaluate(async () => {
      await chrome.runtime.sendMessage({
        source: 'offgrid',
        payload: { type: 'chats.change', change: { kind: 'clear' } }
      })
    })

    await page.getByRole('button', { name: 'Chat history' }).click()
    const drawer = page.getByRole('dialog', { name: 'Chat history' })
    await drawer.getByLabel('Search chats').fill('  lisbon  ')
    // Desktop returns a title and a plain text snippet for the trimmed query.
    await expect(drawer.getByRole('button', { name: /^lisbon itinerary/ })).toBeVisible()
    await expect(drawer.getByRole('button', { name: /^regex help/ })).toHaveCount(0)

    await drawer.getByLabel('Search chats').fill('')
    await drawer.getByRole('button', { name: 'Delete lisbon itinerary' }).click()
    await drawer
      .getByRole('alertdialog', { name: 'Delete lisbon itinerary?' })
      .getByRole('button', { name: 'Delete' })
      .click()
    await expect(drawer.getByRole('button', { name: 'lisbon itinerary', exact: true })).toHaveCount(
      0
    )

    // Deletion reaches Desktop once. A later pull cannot restore it.
    await expect
      .poll(async () =>
        (await gateway!.desktop.conversations()).some((chat) => chat.title === 'lisbon itinerary')
      )
      .toBe(false)
    await page.close()
    const reopened = await openPanel(context)
    await reopened.getByRole('button', { name: 'Chat history' }).click()
    await expect(reopened.getByRole('button', { name: 'regex help', exact: true })).toBeVisible()
    await expect(
      reopened.getByRole('button', { name: 'lisbon itinerary', exact: true })
    ).toHaveCount(0)
  })

  test('starter cards send a page question from an empty chat', async () => {
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await expect(page.getByRole('button', { name: /^Model: / })).toBeVisible()
    await page.screenshot({ path: 'e2e/screenshots/sidepanel-empty.png' })

    // The panel is an extension page, so page text is unavailable and the starter must
    // explain that rather than send a context-free "summarize".
    await page.getByRole('button', { name: 'Summarize this page' }).click()
    await expect(page.getByRole('status')).toBeVisible()
  })

  test('stop button appears while streaming and cancels', async () => {
    ;({ context, gateway } = await launch('slow'))
    const page = await openPanel(context)
    await expect(page.getByRole('button', { name: /^Model: / })).toBeVisible()

    await send(page, 'Say hello')

    const stop = page.getByRole('button', { name: 'Stop' })
    await expect(stop).toBeVisible()
    await expect(page.getByLabel('Off Grid', { exact: true }).last()).toContainText('Working')
    await stop.click()
    // Cancelling must settle the turn, not leave the panel stuck on Stop forever.
    await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeVisible()
    // As the desktop shows it: what arrived stays, "Work stopped", no error and no Retry.
    const answer = page.getByLabel('Off Grid', { exact: true }).last()
    await expect(answer).toContainText('Working')
    await expect(answer).toContainText('Work stopped')
    await expect(answer.getByRole('button', { name: 'Retry' })).toHaveCount(0)
    await page.screenshot({ path: 'e2e/screenshots/sidepanel-cancelled.png' })
  })
})
