import { test, expect, type BrowserContext } from '@playwright/test'
import { type StubGateway } from './fixtures/gateway'
import { launch, pageWithPanel, pairPanel } from './fixtures/extension'
import { offerCard } from './fixtures/closed-shadow'

// The save offer shows the login for editing. It must do that without handing the page
// anything: the card is our extension page in a frame, and the page only ever learns a
// ticket. A hostile synthetic page tries to read the card and to hear the user edit it, and
// prints what it got; the test reads that print-out the way a person would.

const SNOOP = 'http://127.0.0.1:7878/pages/signup-snoop.html'
const TYPED = 'typed-by-hand-1'
const EDITED = 'Edited-in-card-7'

test.describe('save offer isolation', () => {
  let context: BrowserContext
  let gateway: StubGateway | null

  test.afterEach(async () => {
    await context?.close()
    await gateway?.close()
  })

  test('the page cannot read the offer card or hear the password being edited in it', async () => {
    ;({ context, gateway } = await launch('ok', { grantAllSites: true }))
    const { page, panel } = await pageWithPanel(context, SNOOP)
    await pairPanel(panel)
    await panel.getByRole('button', { name: 'Vault', exact: true }).click()
    await expect(panel.getByRole('list', { name: 'Vault items' })).toBeVisible()

    const signUp = async (password: string) => {
      await page.reload()
      await page.getByLabel('Email').fill('typed@offgrid.test')
      await page.getByLabel('New password').fill(password)
      await page.getByLabel('Confirm password').fill(password)
      // Enter submits the form: the vault's own field UI can sit over the button and take a click.
      await page.getByLabel('Confirm password').press('Enter')
    }
    await signUp(TYPED)
    const card = await offerCard(page)
    // The detector needs to know what to look for; it is told in script, not in the DOM.
    await page.evaluate((edited) => ((window as { lookFor?: string }).lookFor = edited), EDITED)

    // The card does hold the login, so what follows is not vacuous.
    await expect(card.getByLabel('Username')).toHaveValue('typed@offgrid.test')
    const password = card.getByLabel('Password', { exact: true })
    await expect(password).toHaveValue(TYPED)

    // A mouse click reaches the field (the old in-page card swallowed it), and the user
    // replaces the password by typing.
    await password.click()
    // The click moves focus into the card's frame a moment later; keys sent before that are lost.
    await expect(password).toBeFocused()
    await page.keyboard.press('ControlOrMeta+A')
    await page.keyboard.type(EDITED)
    await card.getByRole('button', { name: 'Show password' }).click()
    await expect(password).toHaveValue(EDITED)

    const seen = page.getByLabel('What this page saw')
    await expect(seen).toContainText('card host found: true')
    await expect(seen).toContainText('card shadowRoot readable: false')
    await expect(seen).toContainText('card host text: ""')
    await expect(seen).toContainText('attachShadow calls this page saw: 0')
    // A frame in a closed shadow root is not even in window.frames; were it, it is cross-origin.
    await expect(seen).toContainText(/^frames read: \[("blocked",?)*\]$/m)
    await expect(seen).toContainText('keys and input outside the form: []')
    await expect(seen).toContainText('text typed outside the form: ""')
    await expect(seen).toContainText("looked-for text in this page's DOM: false")
    await expect(seen).toContainText('looked-for text in anything heard: false')
    // The only messages the card ever posts: its height and that it is done.
    const messages = (await seen.textContent())?.match(/^messages: (.*)$/m)?.[1] ?? ''
    for (const m of JSON.parse(messages) as string[]) {
      expect(Object.keys(JSON.parse(m) as object)).toEqual(expect.arrayContaining(['offgridFrame']))
      expect(m).not.toContain(TYPED)
      expect(m).not.toContain(EDITED)
    }
    await page.screenshot({ path: 'e2e/screenshots/inline-save-offer-isolation.png' })

    // Save keeps the edit: Desktop now has the edited password, so a sign-up with it is not
    // offered again.
    await card.getByRole('button', { name: 'Save' }).click()
    await expect(card.getByText('Saved to your Off Grid AI vault.')).toBeVisible()
    await signUp(EDITED)
    await page.waitForTimeout(600)
    expect(page.frames().some((f) => f.url().includes('/src/offer/'))).toBe(false)
  })

  test('a page that loads the card itself, without the ticket, gets an empty card', async () => {
    ;({ context, gateway } = await launch('ok', { grantAllSites: true }))
    const { page, panel } = await pageWithPanel(context, SNOOP)
    await pairPanel(panel)
    await page.reload()
    await page.getByLabel('Email').fill('typed@offgrid.test')
    await page.getByLabel('New password').fill(TYPED)
    await page.getByLabel('Confirm password').fill(TYPED)
    // Enter submits the form: the vault's own field UI can sit over the button and take a click.
    await page.getByLabel('Confirm password').press('Enter')
    const real = await offerCard(page)
    const base = real.url().split('#')[0] ?? ''

    // The page frames the card page with a guessed ticket: the worker answers nothing.
    await page.evaluate((src) => {
      const f = document.createElement('iframe')
      f.id = 'forged'
      f.src = `${src}#0f8b6a2e-3c1d-4e5f-9a7b-1c2d3e4f5a6b`
      document.body.append(f)
    }, base)
    await expect
      .poll(() => page.frames().filter((f) => f.url().includes('/src/offer/')).length)
      .toBe(2)
    const forged = page
      .frames()
      .find((f) => f.url().endsWith('#0f8b6a2e-3c1d-4e5f-9a7b-1c2d3e4f5a6b'))
    await forged?.waitForLoadState()
    await page.waitForTimeout(400)
    await expect(forged!.getByLabel('Password', { exact: true })).toHaveCount(0)
    await expect(real.getByLabel('Password', { exact: true })).toHaveValue(TYPED)
  })
})
