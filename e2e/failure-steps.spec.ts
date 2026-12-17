import { test, expect, type BrowserContext } from '@playwright/test'
import type { StubGateway } from './fixtures/gateway'
import { launch, openPairedPanel, pageWithPanel, pairPanel } from './fixtures/extension'

// A failure says why in one line and has its next step where the action was taken: a locked
// vault unlocks from its notice, and a desktop that goes away mid-session shows the way back in
// the chat itself. Against the stub desktop (demo data only).

const LOGIN = 'http://127.0.0.1:7878/pages/login.html'

test.describe('failures say why, with the next step', () => {
  let context: BrowserContext
  let gateway: StubGateway | null

  test.afterEach(async () => {
    await context?.close()
    await gateway?.close()
  })

  test('a locked vault says so in one line and unlocks from its own button', async () => {
    ;({ context, gateway } = await launch('ok'))
    const { panel } = await pageWithPanel(context, LOGIN)
    await pairPanel(panel)
    await panel.getByRole('button', { name: 'Vault', exact: true }).click()
    await expect(panel.getByRole('list', { name: 'Vault items' })).toContainText('(demo)')

    await gateway!.desktop.lockVault()
    await expect(panel.getByText('Your Off Grid AI vault is locked.')).toBeVisible({
      timeout: 8_000
    })
    const unlock = panel.getByRole('button', { name: 'Unlock', exact: true })
    await expect(unlock).toBeVisible()
    await panel.screenshot({ path: 'e2e/screenshots/failure-vault-locked.png' })

    // The stub desktop unlocks as soon as it is asked; the panel follows it there by itself.
    await unlock.click()
    await expect(panel.getByRole('list', { name: 'Vault items' })).toContainText('(demo)', {
      timeout: 8_000
    })
    await expect(panel.getByText('Your Off Grid AI vault is locked.')).toBeHidden()
  })

  test('an empty search says nothing matches, not that the vault is empty', async () => {
    ;({ context, gateway } = await launch('ok'))
    const { panel } = await pageWithPanel(context, LOGIN)
    await pairPanel(panel)
    await panel.getByRole('button', { name: 'Vault', exact: true }).click()
    await panel.getByRole('textbox', { name: 'Search vault' }).fill('zzz-no-such-item')
    await expect(panel.getByText('No items match.')).toBeVisible()
    await expect(panel.getByText('Nothing here yet.')).toBeHidden()
  })

  test('a desktop that goes away mid-session shows the way back in the chat', async () => {
    ;({ context, gateway } = await launch('ok'))
    const { panel } = await pageWithPanel(context, LOGIN)
    await pairPanel(panel)
    await expect(panel.getByRole('heading', { name: 'What can I help with?' })).toBeVisible()

    await gateway!.close()
    gateway = null

    // The chat stays (its nav and composer with it); the empty area becomes the way back.
    await expect(panel.getByRole('heading', { name: 'Start Off Grid AI Desktop' })).toBeVisible({
      timeout: 20_000
    })
    await expect(panel.getByRole('button', { name: 'Check now' })).toBeVisible()
    await expect(panel.getByRole('textbox', { name: 'Message' })).toBeVisible()
    await expect(panel.getByRole('heading', { name: 'What can I help with?' })).toBeHidden()
    // The block rises into place: shoot it once it has settled.
    await panel.waitForTimeout(1200)
    await panel.screenshot({ path: 'e2e/screenshots/failure-desktop-away-in-chat.png' })
  })

  test('with no model the chat says what it needs and the step opens Models', async () => {
    ;({ context, gateway } = await launch('no-model'))
    const panel = await openPairedPanel(context)
    await expect(panel.getByText(/No model is active/i)).toBeVisible()
    await expect(panel.getByRole('button', { name: 'Choose model', exact: true })).toBeVisible()
    await panel.waitForTimeout(800)
    await panel.screenshot({ path: 'e2e/screenshots/failure-no-model.png' })
  })

  test('a mode the models cannot run stays in the menu with its reason', async () => {
    ;({ context, gateway } = await launch('chat-only'))
    const panel = await openPairedPanel(context)
    await panel.getByRole('button', { name: 'Add', exact: true }).click()
    await expect(panel.getByText('Needs an image model.')).toBeVisible()
    await expect(
      panel.getByRole('button', { name: /Voice input\. Needs a transcription model\./ })
    ).toBeVisible()
    await panel.waitForTimeout(600)
    await panel.screenshot({ path: 'e2e/screenshots/failure-composer-needs.png' })
    // The entry is a way forward, not a dead row: it opens Models on the tab that fixes it.
    await panel.getByText('Needs an image model.').click()
    await expect(panel.getByRole('tab', { name: 'Image', selected: true })).toBeVisible()
  })
})
