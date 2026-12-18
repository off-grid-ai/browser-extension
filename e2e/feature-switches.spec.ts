import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { type StubGateway } from './fixtures/gateway'
import { launch, openSettings, pageWithPanel, pairPanel } from './fixtures/extension'
import { locateInShadow, offerCard } from './fixtures/closed-shadow'

// Vault and Scribe can each be switched off in Settings → Features. Off means gone from this
// browser: no save offer after a sign-up, no key icon in a login field, no Vault screen in the
// panel, and no writing help in a text box. A support user switched Vault off and was still asked
// to save a password; the sign-up below is that case.

const SIGNUP = 'http://127.0.0.1:7878/pages/signup-snoop.html'
const LOGIN = 'http://127.0.0.1:7878/pages/login-snoop.html'
const COMPOSE = 'http://127.0.0.1:7878/pages/compose.html'
const KEY_ICON = 'Fill from Off Grid AI vault'

async function switchOff(panel: Page, feature: 'Vault' | 'Scribe'): Promise<void> {
  await openSettings(panel, 'Features')
  const toggle = panel.getByRole('switch', { name: feature, exact: true })
  await expect(toggle).toBeChecked()
  await toggle.click()
  await expect(toggle).not.toBeChecked()
}

async function signUp(page: Page, password: string): Promise<void> {
  await page.goto(SIGNUP)
  await page.getByLabel('Email').fill('typed@offgrid.test')
  await page.getByLabel('New password').fill(password)
  await page.getByLabel('Confirm password').fill(password)
  await page.getByLabel('Confirm password').press('Enter')
}

const offerShown = (page: Page) => page.frames().some((f) => f.url().includes('/src/offer/'))

test.describe('feature switches', () => {
  let context: BrowserContext
  let gateway: StubGateway | null

  test.afterEach(async () => {
    await context?.close()
    await gateway?.close()
  })

  test('Vault off: no save offer, no key icon, no Vault screen', async () => {
    ;({ context, gateway } = await launch('ok', { grantAllSites: true }))
    const { page, panel } = await pageWithPanel(context, SIGNUP)
    await pairPanel(panel)

    // On, a sign-up is offered for saving and the login field has the key icon.
    await signUp(page, 'first-pass-1')
    await offerCard(page)
    await page.goto(LOGIN)
    await page.getByLabel('Username').click()
    await expect.poll(() => locateInShadow(page, 'button', KEY_ICON)).not.toBeNull()

    await switchOff(panel, 'Vault')
    await expect(panel.getByRole('button', { name: 'Vault', exact: true })).toHaveCount(0)

    // Off, the same sign-up is not offered and the login field has no key icon.
    await signUp(page, 'second-pass-2')
    await page.waitForTimeout(1500)
    expect(offerShown(page)).toBe(false)
    await page.goto(LOGIN)
    await page.getByLabel('Username').click()
    await page.waitForTimeout(1000)
    expect(await locateInShadow(page, 'button', KEY_ICON)).toBeNull()
    await page.screenshot({ path: 'e2e/screenshots/feature-switches-vault-off.png' })
    await panel.screenshot({ path: 'e2e/screenshots/feature-switches-settings.png' })
  })

  test('Offer to save off: no save offer, and the Vault still fills', async () => {
    ;({ context, gateway } = await launch('ok', { grantAllSites: true }))
    const { page, panel } = await pageWithPanel(context, SIGNUP)
    await pairPanel(panel)
    await openSettings(panel, 'Features')
    const ask = panel.getByRole('switch', { name: 'Offer to save passwords and cards' })
    await expect(ask).toBeChecked()
    await ask.click()
    await expect(ask).not.toBeChecked()

    await signUp(page, 'third-pass-3')
    await page.waitForTimeout(1500)
    expect(offerShown(page)).toBe(false)
    await page.goto(LOGIN)
    await page.getByLabel('Username').click()
    await expect.poll(() => locateInShadow(page, 'button', KEY_ICON)).not.toBeNull()
  })

  test('Scribe off: no writing help in a text box, no Writing screen', async () => {
    ;({ context, gateway } = await launch('ok', { grantAllSites: true }))
    const { page, panel } = await pageWithPanel(context, COMPOSE)
    await pairPanel(panel)

    // On, Scribe counts the two misspellings in the compose box (loaded now that it is paired).
    await page.setViewportSize({ width: 900, height: 640 })
    await page.reload()
    await page.getByRole('textbox', { name: 'Message body' }).click()
    await expect.poll(() => locateInShadow(page, 'button', '2 writing issues')).not.toBeNull()

    await switchOff(panel, 'Scribe')
    await expect(panel.getByRole('button', { name: 'Writing', exact: true })).toHaveCount(0)

    // Off, a fresh load of the page gets no Scribe at all.
    await page.reload()
    await page.getByRole('textbox', { name: 'Message body' }).click()
    await page.waitForTimeout(1500)
    await expect(page.locator('offgrid-scribe')).toHaveCount(0)
    expect(await locateInShadow(page, 'button', '2 writing issues')).toBeNull()
  })
})
