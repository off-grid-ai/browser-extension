// Launching the BUILT extension against the stub gateway, shared by every panel spec.

import { chromium, expect, type BrowserContext, type Page } from '@playwright/test'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startStubGateway, type Scenario, type StubGateway } from './gateway'
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'

const here = dirname(fileURLToPath(import.meta.url))
export const EXTENSION_PATH = resolve(here, '../../dist/chrome')

/**
 * A TEST-ONLY copy of the built extension with all-sites access already granted (as the
 * optional grant would be), because Playwright cannot click Chrome's permission prompt. The
 * product build is untouched; the manifest guard still checks dist/.
 */
function buildWithAllSitesGranted(): string {
  const dir = resolve(tmpdir(), 'offgrid-e2e-all-sites')
  rmSync(dir, { recursive: true, force: true })
  cpSync(EXTENSION_PATH, dir, { recursive: true })
  const path = resolve(dir, 'manifest.json')
  const manifest = JSON.parse(readFileSync(path, 'utf8')) as {
    host_permissions: string[]
    optional_host_permissions?: string[]
  }
  manifest.host_permissions = [...manifest.host_permissions, '<all_urls>']
  delete manifest.optional_host_permissions
  writeFileSync(path, JSON.stringify(manifest))
  return dir
}

export async function launch(
  scenario: Scenario | null,
  opts: {
    grantAllSites?: boolean
    /** A profile kept between runs (pairing included). Empty: a throwaway profile. */
    profileDir?: string
    /**
     * Background tabs throttled as in a person's browser. Playwright turns that off by default,
     * which would hide how a task tab in the background behaves.
     */
    realBackground?: boolean
  } = {}
): Promise<{ context: BrowserContext; gateway: StubGateway | null }> {
  const gateway = scenario ? await startStubGateway(scenario) : null
  const extension = opts.grantAllSites ? buildWithAllSitesGranted() : EXTENSION_PATH
  const context = await chromium.launchPersistentContext(opts.profileDir ?? '', {
    // Full Chromium, not chrome-headless-shell, which does not support MV3 extensions.
    channel: 'chromium',
    // Opt-in headed run, for behaviour that differs with a real window (background tabs).
    headless: process.env.OFFGRID_E2E_HEADED !== '1',
    ...(opts.realBackground
      ? {
          ignoreDefaultArgs: [
            '--disable-background-timer-throttling',
            '--disable-backgrounding-occluded-windows',
            '--disable-renderer-backgrounding'
          ]
        }
      : {}),
    // Dark, Off Grid's primary theme; the theme spec flips it to check light and system.
    colorScheme: 'dark',
    // Opt-in evidence for synthetic UI runs; no user browsing is recorded.
    ...(process.env.OFFGRID_E2E_VIDEO_DIR
      ? {
          recordVideo: { dir: process.env.OFFGRID_E2E_VIDEO_DIR, size: { width: 400, height: 700 } }
        }
      : {}),
    // Opt-in override for environments whose preinstalled Chromium differs from the pinned
    // Playwright build (e.g. cloud containers). Unset everywhere else.
    ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}),
    args: [
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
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
  await page.getByRole('textbox', { name: 'Message' }).fill(text)
  await page.getByRole('button', { name: 'Send' }).click()
}

/**
 * A web page in one window and the panel in a detached window, the way the agent and vault
 * e2e need it: the panel acts on the page the user is browsing.
 */
export async function pageWithPanel(
  context: BrowserContext,
  url: string
): Promise<{ page: Page; panel: Page }> {
  const page = await context.newPage()
  await page.goto(url)
  const id = await extensionId(context)
  // The extension's own worker, by URL: a stale handle from before a worker restart has no
  // chrome.* APIs.
  const worker =
    context.serviceWorkers().find((w) => w.url().includes(`${id}/background.js`)) ??
    (await context.waitForEvent('serviceworker'))
  // A just-started worker can be evaluated before its extension APIs are bound.
  await expect
    .poll(() => worker.evaluate(() => typeof chrome !== 'undefined' && Boolean(chrome.windows)))
    .toBe(true)
  const panelPromise = context.waitForEvent('page')
  await worker.evaluate(
    (panelUrl) => chrome.windows.create({ url: panelUrl, type: 'popup', width: 400, height: 700 }),
    `chrome-extension://${id}/src/sidepanel/index.html`
  )
  const panel = await panelPromise
  await panel.waitForLoadState()
  await panel.setViewportSize({ width: 400, height: 700 })
  return { page, panel }
}

/** Pair through the public setup screen before using Pro features. */
/** Opens a Settings page from the chat, or from another Settings page, and a tab on it. */
export async function openSettings(panel: Page, page: string, tab?: string): Promise<void> {
  // The list's row, not the nav icon of the same name above it.
  const row = panel
    .getByRole('region', { name: 'Settings' })
    .getByRole('listitem')
    .getByRole('button', { name: page })
  await panel.getByRole('button', { name: 'Settings', exact: true }).click()
  await row.click()
  if (tab) await panel.getByRole('tab', { name: tab }).click()
}

/** Back from a Settings page to the list, and from the list to the chat. */
export async function leaveSettings(panel: Page): Promise<void> {
  await panel.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(panel.getByRole('region', { name: 'Settings' })).toBeVisible()
  await panel.getByRole('button', { name: 'Back', exact: true }).click()
}

export async function pairPanel(panel: Page): Promise<void> {
  await panel.getByRole('button', { name: 'Pair with desktop' }).click()
  await expect(panel.getByRole('textbox', { name: 'Message' })).toBeVisible()
}

export async function openPairedPanel(context: BrowserContext): Promise<Page> {
  const panel = await openPanel(context)
  const pairing = panel.getByRole('button', { name: 'Pair with desktop' })
  await expect(pairing.or(panel.getByRole('textbox', { name: 'Message' }))).toBeVisible()
  if (await pairing.isVisible()) await pairPanel(panel)
  return panel
}
