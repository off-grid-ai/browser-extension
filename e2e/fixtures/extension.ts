// Launching the BUILT extension against the stub gateway, shared by every panel spec.

import { chromium, type BrowserContext, type Page } from '@playwright/test'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startStubGateway, type Scenario, type StubGateway } from './gateway'

const here = dirname(fileURLToPath(import.meta.url))
export const EXTENSION_PATH = resolve(here, '../../dist/chrome')

export async function launch(
  scenario: Scenario | null
): Promise<{ context: BrowserContext; gateway: StubGateway | null }> {
  const gateway = scenario ? await startStubGateway(scenario) : null
  const context = await chromium.launchPersistentContext('', {
    // Full Chromium, not chrome-headless-shell, which does not support MV3 extensions.
    channel: 'chromium',
    // Opt-in override for environments whose preinstalled Chromium differs from the pinned
    // Playwright build (e.g. cloud containers). Unset everywhere else.
    ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}),
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
      // A synthetic microphone that auto-grants, so voice input runs without a real device
      // or a permission prompt Playwright cannot click.
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--autoplay-policy=no-user-gesture-required'
    ]
  })
  return { context, gateway }
}

export async function extensionId(context: BrowserContext): Promise<string> {
  let [worker] = context.serviceWorkers()
  if (!worker) {
    worker = await context.waitForEvent('serviceworker')
  }
  return new URL(worker.url()).host
}

export async function openPanel(context: BrowserContext): Promise<Page> {
  const id = await extensionId(context)
  const page = await context.newPage()
  await page.setViewportSize({ width: 400, height: 700 })
  await page.goto(`chrome-extension://${id}/src/sidepanel/index.html`)
  return page
}

export async function send(page: Page, text: string): Promise<void> {
  await page.getByLabel('Message').fill(text)
  await page.getByRole('button', { name: 'Send' }).click()
}
