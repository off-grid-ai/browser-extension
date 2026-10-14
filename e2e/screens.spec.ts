import { test, expect, type BrowserContext } from '@playwright/test'
import type { StubGateway } from './fixtures/gateway'
import { launch, openPairedPanel as openPanel, send } from './fixtures/extension'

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
    await page
      .getByRole('dialog', { name: 'Chat history' })
      .getByRole('button', { name: 'Models' })
      .click()
    const screen = page.getByRole('region', { name: 'Models' })

    const cards = screen.getByRole('listitem')
    await expect(cards.first()).toContainText('Stub Model 4B')
    await expect(cards.first()).toContainText('Active')
    // Only what the desktop has: vision and remote models included, nothing to download.
    await expect(screen.getByRole('listitem', { name: 'Stub Large 27B' })).toContainText('Use')
    await expect(screen.getByRole('listitem', { name: 'Gemini Flash (demo)' })).toBeVisible()
    await expect(screen.getByRole('button', { name: /Download/ })).toHaveCount(0)
    await expect(screen.getByRole('listitem', { name: 'Stub Huge 70B' })).toHaveCount(0)
    await page.screenshot({ path: 'e2e/screenshots/models-text.png' })

    await screen.getByRole('tab', { name: 'Voice' }).click()
    await expect(screen.getByRole('listitem', { name: 'Kokoro 82M' })).toContainText('Active')

    // Tasks, as in the desktop's Models screen: its installed task models, and switching.
    await screen.getByRole('tab', { name: 'Tasks' }).click()
    await expect(screen.getByRole('listitem', { name: 'Stub Grounder 7B' })).toContainText('Active')
    const decider = screen.getByRole('listitem', { name: 'Stub Decider 2B' })
    await decider.getByRole('button', { name: 'Use' }).click()
    await expect(decider).toContainText('Active')
    expect(gateway?.management.log).toContainEqual(expect.stringContaining('"kind":"computer_use"'))
    await page.screenshot({ path: 'e2e/screenshots/models-computer-use.png' })
  })

  test('Use on an image model sticks, though the desktop reports its file name', async () => {
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await page.getByRole('button', { name: 'Chat history' }).click()
    await page
      .getByRole('dialog', { name: 'Chat history' })
      .getByRole('button', { name: 'Models' })
      .click()
    await page.getByRole('tab', { name: 'Image' }).click()
    const card = page.getByRole('listitem', { name: 'Stub Diffusion' })

    await card.getByRole('button', { name: 'Use' }).click()
    await expect(card).toContainText('Active')
    await expect(page.getByRole('status')).toHaveCount(0)
    await expect
      .poll(() => gateway?.management.log)
      .toContain('models.activate {"id":"stub-image","kind":"image"}')
    await page.screenshot({ path: 'e2e/screenshots/models-image-active.png' })
  })

  test('history renames a chat and asks before deleting one', async () => {
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await expect(page.getByRole('button', { name: /^Model: / })).toBeVisible()
    await send(page, 'Plan a trip to Lisbon')
    await expect(page.getByText('Hello from the stub')).toBeVisible()
    await page.getByRole('button', { name: 'Chat history' }).click()
    const drawer = page.getByRole('dialog', { name: 'Chat history' })
    const row = (name: string) => drawer.getByRole('button', { name, exact: true })

    await row('Plan a trip to Lisbon').hover()
    await drawer.getByRole('button', { name: /^Rename Plan a trip/ }).click()
    const rename = drawer.getByRole('textbox', { name: /^Rename Plan a trip/ })
    await rename.fill('Lisbon in May')
    await rename.press('Enter')
    await expect(row('Lisbon in May')).toBeVisible()

    await row('Lisbon in May').hover()
    await drawer.getByRole('button', { name: 'Delete Lisbon in May', exact: true }).click()
    const confirm = drawer.getByRole('alertdialog', { name: 'Delete Lisbon in May?' })
    await expect(confirm).toContainText('It goes from Off Grid AI Desktop too.')
    await confirm.getByRole('button', { name: 'Keep' }).click()
    await expect(row('Lisbon in May')).toBeVisible()
    await row('Lisbon in May').hover()
    await drawer.getByRole('button', { name: 'Delete Lisbon in May', exact: true }).click()
    await drawer.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
    await expect(row('Lisbon in May')).toHaveCount(0)
  })

  test('Models search filters by name and tag', async () => {
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await page.getByRole('button', { name: 'Chat history' }).click()
    await page
      .getByRole('dialog', { name: 'Chat history' })
      .getByRole('button', { name: 'Models' })
      .click()
    await page.getByLabel('Search models').fill('coding')
    await expect(page.getByRole('listitem')).toHaveCount(1)
    await expect(page.getByRole('listitem').first()).toContainText('Stub Coder 7B')
  })

  test('Settings reads the desktop settings and writes a change through the paired bridge', async () => {
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await page.getByRole('button', { name: 'Settings' }).click()
    const screen = page.getByRole('region', { name: 'Settings' })

    const temperature = screen.getByRole('slider', { name: 'Temperature' })
    await expect(temperature).toHaveAttribute('aria-valuenow', '0.7')
    await expect(screen.getByLabel('Context window')).toHaveValue('16384')
    await expect(screen.getByRole('slider', { name: 'Maximum tool calls' })).toHaveAttribute(
      'aria-valuenow',
      '25'
    )
    await expect(screen.getByLabel('Thinking budget')).toHaveValue('0')
    await expect(screen.getByLabel('Speculative decoding')).toHaveValue('off')
    // A change reaches the desktop, not just the screen.
    await screen.getByLabel('Thinking budget').selectOption('512')
    await screen.getByLabel('Speculative decoding').selectOption('ngram')
    await expect
      .poll(() => gateway?.management.settings)
      .toMatchObject({ reasoningBudget: 512, speculativeDecoding: 'ngram' })
    await page.screenshot({ path: 'e2e/screenshots/settings-text.png', fullPage: true })

    await temperature.focus()
    await temperature.press('Home')
    await expect(temperature).toHaveAttribute('aria-valuenow', '0')
    for (let step = 1; step <= 24; step++) {
      await temperature.press('ArrowRight')
      await expect(temperature).toHaveAttribute(
        'aria-valuenow',
        String(Number((step * 0.05).toFixed(2)))
      )
    }
    await expect.poll(() => gateway?.management.settings.temperature).toBe(1.2)
    await expect(temperature).toHaveAttribute('aria-valuenow', '1.2')

    // A launch-time setting says it restarts the model.
    await screen.getByRole('radio', { name: 'q8_0' }).click()
    await expect(screen.getByRole('radio', { name: 'q8_0' })).toHaveAttribute(
      'aria-checked',
      'true'
    )
    await expect.poll(() => gateway?.management.settings.kvCacheType).toBe('q8_0')
  })

  test('Settings voice tab shows and saves Desktop voice settings', async () => {
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByRole('tab', { name: 'Voice' }).click()
    await expect(page.getByRole('slider', { name: 'Playback speed' })).toHaveAttribute(
      'aria-valuenow',
      '1'
    )
    await page.getByRole('combobox', { name: 'Desktop voice' }).selectOption('bm_george')
    await page.screenshot({ path: 'e2e/screenshots/settings-voice.png' })

    // The choice lives in Desktop, so a reloaded panel reads it back from there.
    await page.reload()
    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByRole('tab', { name: 'Voice' }).click()
    await expect(page.getByRole('combobox', { name: 'Desktop voice' })).toHaveValue('bm_george')
  })

  test('Settings tabs work from the keyboard alone', async () => {
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await page.getByRole('button', { name: 'Settings' }).click()
    const screen = page.getByRole('region', { name: 'Settings' })
    const tablist = screen.getByRole('tablist', { name: 'Settings section' })
    const textTab = tablist.getByRole('tab', { name: 'Text' })
    const imageTab = tablist.getByRole('tab', { name: 'Image' })
    const generalTab = tablist.getByRole('tab', { name: 'General' })

    // Only the selected tab is in the Tab order.
    await expect(textTab).toHaveAttribute('tabindex', '0')
    await expect(imageTab).toHaveAttribute('tabindex', '-1')

    await textTab.focus()
    await page.keyboard.press('ArrowRight')
    await expect(imageTab).toBeFocused()
    await expect(imageTab).toHaveAttribute('aria-selected', 'true')
    await expect(imageTab).toHaveAttribute('tabindex', '0')
    await expect(textTab).toHaveAttribute('tabindex', '-1')
    await expect(screen.getByRole('tabpanel')).toHaveAccessibleName('Image')

    await page.keyboard.press('End')
    await expect(generalTab).toBeFocused()
    await expect(screen.getByRole('tabpanel', { name: 'General' })).toContainText('Theme')
    // Visible focus: the keyboard ring is drawn on the focused tab.
    await expect(generalTab).not.toHaveCSS('outline-style', 'none')
    await page.screenshot({ path: 'e2e/screenshots/settings-tabs-keyboard.png' })

    await page.keyboard.press('ArrowRight')
    await expect(textTab).toBeFocused()
    await expect(textTab).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('ArrowLeft')
    await expect(generalTab).toBeFocused()
    await page.keyboard.press('Home')
    await expect(textTab).toBeFocused()
  })

  test('Settings clears only the browser cache', async () => {
    // Clear affects the display cache only. Desktop still owns the saved chats.
    ;({ context, gateway } = await launch('ok'))
    const page = await openPanel(context)
    await page.getByRole('textbox', { name: 'Message' }).fill('kept')
    await page.getByRole('button', { name: 'Send' }).click()
    await expect(page.getByText('Hello from the stub')).toBeVisible()

    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByRole('tab', { name: 'General' }).click()
    await expect(page.getByText('2 cached in this browser', { exact: false })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Delete all' })).toHaveCount(0)
    const desktopChats = await gateway!.desktop.conversations()
    await expect(page.getByText("Clear this browser's copy.", { exact: false })).toBeVisible()
    await page.getByRole('button', { name: 'Clear', exact: true }).click()
    await expect(page.getByText('0 cached in this browser', { exact: false })).toBeVisible()
    expect(await gateway!.desktop.conversations()).toEqual(desktopChats)
    await page.close()
    const reopened = await openPanel(context)
    await reopened.getByRole('button', { name: 'Chat history' }).click()
    await expect(reopened.getByRole('button', { name: 'kept', exact: true })).toBeVisible()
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
    await expect(page.getByRole('region', { name: 'Settings' })).toBeHidden()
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
    await expect(menu.getByRole('menuitemradio', { name: /Stub Huge/ })).toHaveCount(0)
    await page.screenshot({ path: 'e2e/screenshots/model-picker.png', animations: 'disabled' })

    await menu.getByRole('menuitemradio', { name: /Gemini Flash/ }).click()
    await expect(picker).toHaveAccessibleName('Model: Gemini Flash (demo)')
    await expect
      .poll(() => gateway?.management.log)
      .toContain('models.activate {"id":"remote-gemini","kind":"text"}')
  })
})
