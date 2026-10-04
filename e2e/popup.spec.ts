import { test, expect, chromium, type BrowserContext } from '@playwright/test'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startStubGateway, type StubGateway, type Scenario } from './fixtures/gateway'

// Loads the BUILT extension (dist/chrome) in a real Chromium. This is the one check the
// unit suite cannot give: does the packaged extension load with its real manifest, does
// the worker start, and does the popup render.

// package.json is type:module, so __dirname does not exist here.
const here = dirname(fileURLToPath(import.meta.url))
const EXTENSION_PATH = resolve(here, '../dist/chrome')

async function launchWith(scenario: Scenario | null) {
  const gateway = scenario ? await startStubGateway(scenario) : null
  const context = await chromium.launchPersistentContext('', {
    // `channel: 'chromium'` selects the FULL Chromium build with the new headless mode.
    // Playwright's default headless target is chrome-headless-shell, which does not
    // support MV3 extensions at all — the service worker simply never starts and every
    // spec dies on waitForEvent('serviceworker') with an unhelpful timeout.
    channel: 'chromium',
    // Opt-in override for environments whose preinstalled Chromium differs from the pinned
    // Playwright build (e.g. cloud containers). Unset everywhere else.
    ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}),
    args: [`--disable-extensions-except=${EXTENSION_PATH}`, `--load-extension=${EXTENSION_PATH}`]
  })
  return { context, gateway }
}

async function openPopup(context: BrowserContext) {
  let [worker] = context.serviceWorkers()
  if (!worker) {
    worker = await context.waitForEvent('serviceworker')
  }
  const extensionId = new URL(worker.url()).host
  const page = await context.newPage()
  // Match the real popup viewport so screenshots in a PR look like what a user sees,
  // not a 400px column stranded in a 1280px window.
  await page.setViewportSize({ width: 400, height: 600 })
  await page.goto(`chrome-extension://${extensionId}/src/popup/index.html`)
  return page
}

test.describe('popup', () => {
  let context: BrowserContext
  let gateway: StubGateway | null

  test.afterEach(async () => {
    await context?.close()
    await gateway?.close()
  })

  test('reports the gateway as reachable and lists models', async () => {
    ;({ context, gateway } = await launchWith('ok'))
    const page = await openPopup(context)

    await expect(page.getByRole('heading', { name: 'Off Grid AI' })).toBeVisible()
    await expect(page.getByText('Local')).toBeVisible()
    await expect(
      page.getByText('Ready on this machine: chat, images, read aloud, voice input.')
    ).toBeVisible()
    await page.screenshot({ path: 'e2e/screenshots/popup-gateway-up.png' })
  })

  test('tells the user the desktop app is not running when nothing answers', async () => {
    // The most common real-world state. The message must name the fix, not just fail.
    ;({ context, gateway } = await launchWith(null))
    const page = await openPopup(context)

    await expect(page.getByText('Offline')).toBeVisible()
    await expect(page.getByText(/Off Grid AI Desktop is not running/)).toBeVisible()
    await page.screenshot({ path: 'e2e/screenshots/popup-gateway-down.png' })
  })

  test('tells the user to activate a model when the gateway is up but empty', async () => {
    ;({ context, gateway } = await launchWith('no-model'))
    const page = await openPopup(context)

    await expect(page.getByText(/activate a model/i)).toBeVisible()
    await page.screenshot({ path: 'e2e/screenshots/popup-no-model.png' })
  })
})
