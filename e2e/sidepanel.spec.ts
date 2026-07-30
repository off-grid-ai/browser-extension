import { test, expect, chromium, type BrowserContext, type Page } from '@playwright/test'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startStubGateway, type Scenario, type StubGateway } from './fixtures/gateway'

// Drives the side panel page from the BUILT extension against the stub gateway. This is the
// one check the unit suite cannot give: the real worker, the real port, the real manifest.
//
// The panel HTML is opened directly as an extension page rather than through Chrome's side
// panel chrome. Playwright cannot click browser UI, and what matters here is the panel's
// own behaviour: does it connect a port, stream deltas, and render failures.

const here = dirname(fileURLToPath(import.meta.url))
const EXTENSION_PATH = resolve(here, '../dist/chrome')

async function launch(scenario: Scenario | null) {
  const gateway = scenario ? await startStubGateway(scenario) : null
  const context = await chromium.launchPersistentContext('', {
    // Full Chromium, not chrome-headless-shell, which does not support MV3 extensions.
    channel: 'chromium',
    args: [`--disable-extensions-except=${EXTENSION_PATH}`, `--load-extension=${EXTENSION_PATH}`]
  })
  return { context, gateway }
}

async function openPanel(context: BrowserContext): Promise<Page> {
  let [worker] = context.serviceWorkers()
  if (!worker) {
    worker = await context.waitForEvent('serviceworker')
  }
  const id = new URL(worker.url()).host
  const page = await context.newPage()
  await page.setViewportSize({ width: 400, height: 700 })
  await page.goto(`chrome-extension://${id}/src/sidepanel/index.html`)
  return page
}

async function send(page: Page, text: string) {
  await page.getByLabel('Message').fill(text)
  await page.getByRole('button', { name: 'Send' }).click()
}

test.describe('side panel chat', () => {
  let context: BrowserContext
  let gateway: StubGateway | null

  test.afterEach(async () => {
    await context?.close()
    await gateway?.close()
  })

  test('streams a reply from the gateway', async () => {
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)

    // The model picker populates from GET /v1/models, which proves the probe round-tripped.
    await expect(page.getByLabel('Model')).toHaveValue('stub-model')
    await expect(page.getByText('Local')).toBeVisible()

    await send(page, 'Say hello')

    await expect(page.getByText('Hello from the stub')).toBeVisible()
    await expect(page.getByText('You')).toBeVisible()
    await page.screenshot({ path: 'e2e/screenshots/sidepanel-streamed-reply.png' })
  })

  test('renders the user turn immediately, before any token arrives', async () => {
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await expect(page.getByLabel('Model')).toHaveValue('stub-model')

    await send(page, 'a question')
    // The prompt must be on screen as its own turn — not swallowed until the reply lands.
    await expect(page.getByText('a question')).toBeVisible()
  })

  test('keeps partial text and explains when the stream is cut', async () => {
    // The desktop app quitting mid-generation. The user must keep what arrived AND be told
    // why it stopped, rather than being left with a truncated answer that looks complete.
    ;({ context, gateway } = await launch('truncated'))
    const page = await openPanel(context)
    await expect(page.getByLabel('Model')).toHaveValue('stub-model')

    await send(page, 'Say hello')

    await expect(page.getByText('Hello from the stub')).toBeVisible()
    await expect(
      page.getByText(/dropped mid-response|connection to Off Grid AI Desktop/i)
    ).toBeVisible()
    await page.screenshot({ path: 'e2e/screenshots/sidepanel-stream-interrupted.png' })
  })

  test('recovers the good tokens from a stream containing a malformed frame', async () => {
    // One bad SSE frame must not discard the tokens that arrived alongside it — the bug the
    // consumeChunk unit test pins, verified here end to end through the real worker.
    ;({ context, gateway } = await launch('malformed'))
    const page = await openPanel(context)
    await expect(page.getByLabel('Model')).toHaveValue('stub-model')

    await send(page, 'Say hello')
    await expect(page.getByText('Hello from the stub')).toBeVisible()
  })

  test('reports the desktop app as offline when nothing is listening', async () => {
    ;({ context, gateway } = await launch(null))
    const page = await openPanel(context)

    await expect(page.getByText('Offline')).toBeVisible()
    await expect(page.getByText(/Off Grid AI Desktop is not running/)).toBeVisible()
    // With no model there is nothing to send to, so the control must be disabled rather
    // than accepting a message that can only fail.
    await page.getByLabel('Message').fill('hello')
    await expect(page.getByRole('button', { name: 'Send' })).toBeDisabled()
    await page.screenshot({ path: 'e2e/screenshots/sidepanel-offline.png' })
  })

  test('tells the user to activate a model when the gateway has none', async () => {
    ;({ context, gateway } = await launch('no-model'))
    const page = await openPanel(context)

    await expect(page.getByText(/activate a model/i)).toBeVisible()
  })

  test('surfaces a clear reason when page text cannot be read', async () => {
    // The panel is an extension page, so there is no host page to extract from. This is the
    // same failure shape as opening the panel without an activeTab grant, and the point is
    // that it explains itself instead of silently sending a context-free question.
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await expect(page.getByLabel('Model')).toHaveValue('stub-model')

    await page.getByLabel('Use page').check()
    await send(page, 'What is on this page?')

    await expect(page.getByRole('status')).toBeVisible()
    await page.screenshot({ path: 'e2e/screenshots/sidepanel-page-text-denied.png' })
  })

  test('hides the screenshot control for a text-only model', async () => {
    // Offering it on a text model was a real footgun: attaching produced a runtime failure
    // that read as an extension bug. The gateway advertises capability via `kind`.
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await expect(page.getByLabel('Model')).toHaveValue('stub-model')

    await expect(page.getByRole('button', { name: 'Attach screenshot' })).toHaveCount(0)
    await expect(page.getByText('No vision model')).toBeVisible()
    await page.screenshot({ path: 'e2e/screenshots/sidepanel-no-vision-model.png' })
  })

  test('offers the screenshot control for a vision model', async () => {
    ;({ context, gateway } = await launch('vision'))
    const page = await openPanel(context)
    await expect(page.getByLabel('Model')).toHaveValue('stub-vision')

    await expect(page.getByRole('button', { name: 'Attach screenshot' })).toBeVisible()
    await expect(page.getByText('No vision model')).toHaveCount(0)
    await page.screenshot({ path: 'e2e/screenshots/sidepanel-vision-model.png' })
  })

  test('holds context across turns', async () => {
    // The panel replays the transcript on every request because the MV3 worker is terminated
    // on idle. Asserted by inspecting what the stub actually received.
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await expect(page.getByLabel('Model')).toHaveValue('stub-model')

    await send(page, 'first question')
    await expect(page.getByText('Hello from the stub')).toBeVisible()

    await send(page, 'second question')
    await expect(page.getByText('second question')).toBeVisible()

    // The second request must carry the first exchange. Without this the model answers
    // every turn cold, which is exactly the reported bug.
    const bodies = gateway?.chatBodies() ?? []
    expect(bodies).toHaveLength(2)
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
    await expect(first.getByLabel('Model')).toHaveValue('stub-model')

    await send(first, 'remember this')
    await expect(first.getByText('Hello from the stub')).toBeVisible()
    await first.close()

    const second = await openPanel(context)
    await expect(second.getByText('remember this')).toBeVisible()
    await expect(second.getByText('Hello from the stub')).toBeVisible()
    await second.screenshot({ path: 'e2e/screenshots/sidepanel-restored.png' })
  })

  test('New chat clears the transcript and does not resurrect it', async () => {
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await expect(page.getByLabel('Model')).toHaveValue('stub-model')

    await send(page, 'first topic')
    await expect(page.getByText('Hello from the stub')).toBeVisible()

    await page.getByRole('button', { name: 'New chat' }).click()
    await expect(page.getByText('first topic')).toHaveCount(0)
    // The control hides itself once there is nothing to clear.
    await expect(page.getByRole('button', { name: 'New chat' })).toHaveCount(0)

    // And it must not come back on reopen — clearing has to reach storage, not just state.
    await page.close()
    const reopened = await openPanel(context)
    await expect(reopened.getByText('first topic')).toHaveCount(0)
  })

  test('stop button appears while streaming and cancels', async () => {
    ;({ context, gateway } = await launch('slow'))
    const page = await openPanel(context)
    await expect(page.getByLabel('Model')).toHaveValue('stub-model')

    await send(page, 'Say hello')

    const stop = page.getByRole('button', { name: 'Stop' })
    await expect(stop).toBeVisible()
    await stop.click()
    // Cancelling must settle the turn, not leave the panel stuck on Stop forever.
    await expect(page.getByRole('button', { name: 'Send' })).toBeVisible()
    await page.screenshot({ path: 'e2e/screenshots/sidepanel-cancelled.png' })
  })
})
