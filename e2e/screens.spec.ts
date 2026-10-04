import { test, expect, type BrowserContext } from '@playwright/test'
import type { StubGateway } from './fixtures/gateway'
import { launch, openPanel } from './fixtures/extension'

// The Models and Settings screens: the desktop's model management and runtime settings,
// driven over the gateway from the panel. The stub records every request, so these assert
// what reached the "desktop", not just what rendered.

test.describe('models and settings', () => {
  let context: BrowserContext
  let gateway: StubGateway | null

  test.afterEach(async () => {
    await context?.close()
    await gateway?.close()
  })

  test('Models lists cards Active first and switches the active model', async () => {
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await expect(page.getByRole('button', { name: /^Model: / })).toBeVisible()

    await page.getByRole('button', { name: 'Chat history' }).click()
    await page.getByRole('button', { name: 'Models' }).click()
    const screen = page.getByRole('region', { name: 'Models' })

    const cards = screen.getByRole('listitem')
    await expect(cards.first()).toContainText('Stub Model 4B')
    await expect(cards.first()).toContainText('Active')
    await expect(screen.getByRole('listitem', { name: 'Stub Coder 7B' })).toContainText('Download')
    await page.screenshot({ path: 'e2e/screenshots/models-text.png' })

    await screen.getByRole('tab', { name: 'Voice' }).click()
    await expect(screen.getByRole('listitem', { name: 'Kokoro 82M' })).toContainText('Active')
  })

  test('Models downloads with progress, then uses the new model', async () => {
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await page.getByRole('button', { name: 'Chat history' }).click()
    await page.getByRole('button', { name: 'Models' }).click()
    const card = page.getByRole('listitem', { name: 'Stub Coder 7B' })

    await card.getByRole('button', { name: 'Download' }).click()
    await expect(card).toContainText('50%')
    await expect(card).toContainText('2.0 GB of 4.0 GB')
    await page.screenshot({ path: 'e2e/screenshots/models-downloading.png' })

    await expect(card.getByRole('button', { name: 'Use' })).toBeVisible({ timeout: 10_000 })
    await card.getByRole('button', { name: 'Use' }).click()
    await expect(card).toContainText('Active')
    expect(gateway?.management.log).toContain(
      'POST /v1/models/activate {"id":"stub-coder","kind":"text"}'
    )
  })

  test('Models search filters by name and tag', async () => {
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await page.getByRole('button', { name: 'Chat history' }).click()
    await page.getByRole('button', { name: 'Models' }).click()
    await page.getByLabel('Search models').fill('coding')
    await expect(page.getByRole('listitem')).toHaveCount(1)
    await expect(page.getByRole('listitem').first()).toContainText('Stub Coder 7B')
  })

  test('Settings reads the desktop settings and writes a clamped change back', async () => {
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await page.getByRole('button', { name: 'Settings' }).click()
    const screen = page.getByRole('region', { name: 'Settings' })

    await expect(screen.getByLabel('Temperature')).toHaveValue('0.7')
    await expect(screen.getByLabel('Context window')).toHaveValue('16384')
    await page.screenshot({ path: 'e2e/screenshots/settings-text.png', fullPage: true })

    await screen.getByLabel('Temperature').fill('1.2')
    await expect(screen.getByRole('status')).toHaveText('Saved to Off Grid AI Desktop')
    expect(gateway?.management.settings.temperature).toBe(1.2)

    // A launch-time setting says it restarts the model.
    await screen.getByRole('button', { name: 'q8_0' }).click()
    await expect(screen.getByRole('status')).toHaveText(/Restarting the model|Saved/)
    await expect.poll(() => gateway?.management.settings.kvCacheType).toBe('q8_0')
  })

  test('Settings voice tab lists desktop voices and stores the choice locally', async () => {
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByRole('tab', { name: 'Voice' }).click()
    await page.getByLabel('Voice', { exact: true }).selectOption('bm_george')
    await page.screenshot({ path: 'e2e/screenshots/settings-voice.png' })

    await page.reload()
    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByRole('tab', { name: 'Voice' }).click()
    await expect(page.getByLabel('Voice', { exact: true })).toHaveValue('bm_george')
  })

  test('Settings can delete every saved chat', async () => {
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await page.getByLabel('Message').fill('to be deleted')
    await page.getByRole('button', { name: 'Send' }).click()
    await expect(page.getByText('Hello from the stub')).toBeVisible()

    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByRole('tab', { name: 'General' }).click()
    page.once('dialog', (d) => void d.accept())
    await page.getByRole('button', { name: 'Delete all' }).click()
    await expect(page.getByText('0 saved in this browser', { exact: false })).toBeVisible()
  })
  test('Settings switches between light, dark and system themes', async () => {
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    const html = page.locator('html')
    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByRole('tab', { name: 'General' }).click()

    await page.getByLabel('Theme').selectOption('light')
    await expect(html).toHaveAttribute('data-theme', 'light')
    await page.screenshot({ path: 'e2e/screenshots/settings-light.png', animations: 'disabled' })
    await page.getByRole('button', { name: 'Back' }).click()
    await page.screenshot({ path: 'e2e/screenshots/panel-light.png', animations: 'disabled' })

    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByRole('tab', { name: 'General' }).click()
    await page.getByLabel('Theme').selectOption('dark')
    await expect(html).toHaveAttribute('data-theme', 'dark')

    // System follows the OS.
    await page.emulateMedia({ colorScheme: 'light' })
    await page.getByLabel('Theme').selectOption('system')
    await expect(html).toHaveAttribute('data-theme', 'light')
    await page.emulateMedia({ colorScheme: 'dark' })
    await expect(html).toHaveAttribute('data-theme', 'dark')
  })
  test('the picker lists every installed and remote model and switches the desktop', async () => {
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    const picker = page.getByRole('button', { name: /^Model: / })
    await expect(picker).toHaveAccessibleName('Model: Stub Model 4B')
    await picker.click()

    const menu = page.getByRole('menu', { name: 'Models' })
    await expect(menu.getByText('On this device')).toBeVisible()
    await expect(menu.getByText('Remote')).toBeVisible()
    await expect(menu.getByRole('menuitemradio', { name: /Stub Model 4B/ })).toHaveAttribute(
      'aria-checked',
      'true'
    )
    // Installed or remote only: a model that is not downloaded is not offered.
    await expect(menu.getByRole('menuitemradio', { name: /Stub Large/ })).toHaveCount(0)
    await page.screenshot({ path: 'e2e/screenshots/model-picker.png', animations: 'disabled' })

    await menu.getByRole('menuitemradio', { name: /Gemini Flash/ }).click()
    await expect(picker).toHaveAccessibleName('Model: Gemini Flash (demo)')
    expect(gateway?.management.log).toContain(
      'POST /v1/models/activate {"id":"remote-gemini","kind":"text"}'
    )
  })
})
