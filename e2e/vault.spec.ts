import { test, expect, type BrowserContext } from '@playwright/test'
import { startStubGateway, type StubGateway } from './fixtures/gateway'
import { launch, pageWithPanel, pairPanel } from './fixtures/extension'
import { locateInShadow, offerCard, pickerFrame, pressInShadow } from './fixtures/closed-shadow'

// The desktop link end to end, against the stub desktop (demo data only): pair, the vault,
// filling a real page, the generator, synced chats. The fill goes through the real worker,
// content script and safety gate.

const LOGIN = 'http://127.0.0.1:7878/pages/login.html'
const PAYMENT = 'http://127.0.0.1:7878/pages/payment.html'
const SIGNUP = 'http://127.0.0.1:7878/pages/signup.html'
const STEP = 'http://127.0.0.1:7878/pages/signin-step.html'
const TRAP = 'http://127.0.0.1:7878/pages/signin-click-trap.html'
const OWNER = 'http://127.0.0.1:7878/pages/signin-click-owner.html'
const STEP_TWO = 'http://127.0.0.1:7878/pages/signin-password.html'

test.describe('vault and desktop link', () => {
  let context: BrowserContext
  let gateway: StubGateway | null

  test.afterEach(async () => {
    await context?.close()
    await gateway?.close()
  })

  test('pairs, lists the vault, and fills the login for this site', async () => {
    ;({ context, gateway } = await launch('ok'))
    const { page, panel } = await pageWithPanel(context, LOGIN)

    await pairPanel(panel)
    await panel.getByRole('button', { name: 'Vault', exact: true }).click()

    const items = panel.getByRole('list', { name: 'Vault items' })
    await expect(items).toContainText('(demo)')
    const site = panel.getByRole('region', { name: 'On this site' })
    await expect(site).toBeVisible()
    await panel.screenshot({ path: 'e2e/screenshots/vault-list.png' })

    await site
      .getByRole('button', { name: /^Fill / })
      .first()
      .click()
    await expect(panel.getByRole('region', { name: 'Vault' }).getByRole('status')).toHaveText(
      /Filled 2 fields/
    )
    await expect(page.getByLabel('Username')).not.toHaveValue('')
    await expect(page.getByLabel('Password')).not.toHaveValue('')
    await page.screenshot({ path: 'e2e/screenshots/vault-filled-page.png' })
  })

  test('fills the email step of a two-step sign in, never the hidden password box', async () => {
    ;({ context, gateway } = await launch('ok'))
    const { page, panel } = await pageWithPanel(context, STEP)
    await pairPanel(panel)
    await panel.getByRole('button', { name: 'Vault', exact: true }).click()
    const site = panel.getByRole('region', { name: 'On this site' })
    await site
      .getByRole('button', { name: /^Fill / })
      .first()
      .click()
    await expect(panel.getByRole('region', { name: 'Vault' }).getByRole('status')).toHaveText(
      /Filled 1 field\./
    )
    await expect(page.getByLabel('Email or phone')).not.toHaveValue('someone@elsewhere.test')
    expect(await page.locator('[name=hiddenPassword]').inputValue()).toBe('')

    // The in-field list still offers the site's logins although the field held another address.
    await page.getByLabel('Email or phone').fill('someone@elsewhere.test')
    await page.getByLabel('Email or phone').click()
    await page.waitForTimeout(400)
    await page.screenshot({ path: 'e2e/screenshots/inline-vault-other-address.png' })
  })

  test('the key icon list fills the password step of a two-step sign in', async () => {
    // The panel's Fill works here; picking the same login from the in-field list must too.
    ;({ context, gateway } = await launch('ok'))
    const { page, panel } = await pageWithPanel(context, STEP_TWO)
    await pairPanel(panel)
    await panel.getByRole('button', { name: 'Vault', exact: true }).click()
    await expect(panel.getByRole('region', { name: 'On this site' })).toBeVisible()
    const password = page.getByLabel('Enter your password')
    await password.click()
    await (await pickerFrame(page)).getByRole('option').first().click()
    await expect(password).not.toHaveValue('')
    expect(await page.locator('[name=hiddenPassword]').inputValue()).toBe('')
  })

  test('fills the password step of a two-step sign in', async () => {
    ;({ context, gateway } = await launch('ok'))
    const { page, panel } = await pageWithPanel(context, STEP_TWO)
    await pairPanel(panel)
    await panel.getByRole('button', { name: 'Vault', exact: true }).click()
    await panel
      .getByRole('region', { name: 'On this site' })
      .getByRole('button', { name: /^Fill / })
      .first()
      .click()
    await expect(panel.getByRole('region', { name: 'Vault' }).getByRole('status')).toHaveText(
      /Filled 1 field\./
    )
    await expect(page.getByLabel('Enter your password')).not.toHaveValue('')
    expect(await page.locator('[name=hiddenPassword]').inputValue()).toBe('')
  })

  test('fills from the key icon inside the sign-in field, LastPass-style', async () => {
    ;({ context, gateway } = await launch('ok'))
    const { page, panel } = await pageWithPanel(context, LOGIN)
    await pairPanel(panel)
    await panel.getByRole('button', { name: 'Vault', exact: true }).click()
    await expect(panel.getByRole('list', { name: 'Vault items' })).toBeVisible()
    await expect(panel.getByRole('region', { name: 'On this site' })).toBeVisible()

    // Focusing the field opens the saved logins for this site under it, in our picker frame.
    const user = page.getByLabel('Username')
    await user.click()
    const picker = await pickerFrame(page)
    await page.screenshot({ path: 'e2e/screenshots/inline-vault-list.png' })
    await picker.getByRole('option').first().click()
    await expect(user).not.toHaveValue('')
    await expect(page.getByLabel('Password')).not.toHaveValue('')
    await page.screenshot({ path: 'e2e/screenshots/inline-vault-filled.png' })
  })

  test('the vault button leaves with its field, never left floating on the page', async () => {
    // Reported: the button sat in the middle of the screen after a sign-in box went away.
    ;({ context, gateway } = await launch('ok'))
    const { page, panel } = await pageWithPanel(context, LOGIN)
    await pairPanel(panel)
    await panel.getByRole('button', { name: 'Vault', exact: true }).click()
    await expect(panel.getByRole('list', { name: 'Vault items' })).toBeVisible()
    const button = () => locateInShadow(page, 'button', 'Fill from Off Grid AI vault')

    const user = page.getByLabel('Username')
    await user.click()
    await expect.poll(button).not.toBeNull()
    // Focus elsewhere on the page: the button goes with the field's focus.
    await page.locator('body').click({ position: { x: 5, y: 5 } })
    await expect.poll(button).toBeNull()

    await user.click()
    await expect.poll(button).not.toBeNull()
    // The sign-in box fades out while its field keeps focus, as a modal closing does.
    await user.evaluate((el) => {
      ;(el.closest('form') ?? el).setAttribute('style', 'opacity: 0')
    })
    await expect.poll(button).toBeNull()
  })

  test('the in-field list still fills on a page that swallows outside clicks', async () => {
    // A page whose window-level capture handler stops every click outside its own DOM.
    // The list must still work there: this is the "picked it and nothing happened" report.
    ;({ context, gateway } = await launch('ok'))
    const { page, panel } = await pageWithPanel(context, TRAP)
    await pairPanel(panel)
    await panel.getByRole('button', { name: 'Vault', exact: true }).click()
    await expect(panel.getByRole('list', { name: 'Vault items' })).toBeVisible()
    const user = page.getByLabel('Username')
    await user.click()
    await (await pickerFrame(page)).getByRole('option').first().click()
    await expect(user).not.toHaveValue('')
    await expect(page.getByLabel('Password')).not.toHaveValue('')
  })

  test('the in-field list fills even where the page stops every click before us', async () => {
    // The page registers its window handler first and calls stopImmediatePropagation, the
    // "picked it, the list vanished, nothing filled" report. The registered content script
    // runs at document_start, so the list's guard is registered first and still gets the pick.
    ;({ context, gateway } = await launch('ok', { grantAllSites: true }))
    const { page, panel } = await pageWithPanel(context, OWNER)
    await pairPanel(panel)
    await panel.getByRole('button', { name: 'Vault', exact: true }).click()
    await expect(panel.getByRole('list', { name: 'Vault items' })).toBeVisible()
    await page.reload()
    const user = page.getByLabel('Username')
    await user.click()
    await (await pickerFrame(page)).getByRole('option').first().click()
    await expect(user).not.toHaveValue('')
    await expect(page.getByLabel('Password')).not.toHaveValue('')
  })

  test('a script on the page cannot pick an account for the user', async () => {
    ;({ context, gateway } = await launch('ok'))
    const { page, panel } = await pageWithPanel(context, LOGIN)
    await pairPanel(panel)
    await panel.getByRole('button', { name: 'Vault', exact: true }).click()
    await expect(panel.getByRole('list', { name: 'Vault items' })).toBeVisible()
    const user = page.getByLabel('Username')
    await user.click()
    await page.waitForTimeout(400)
    const box = await user.boundingBox()
    const at = { x: (box?.x ?? 0) + 60, y: (box?.y ?? 0) + (box?.height ?? 0) + 66 }
    // A synthetic click (isTrusted: false) at the row, as a hostile page would send.
    await page.evaluate(({ x, y }) => {
      const target = document.elementFromPoint(x, y)
      target?.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: y }))
    }, at)
    await page.waitForTimeout(500)
    await expect(user).toHaveValue('')
  })

  test('opens an item with masked secrets and a live authenticator code', async () => {
    ;({ context, gateway } = await launch('ok'))
    const { panel } = await pageWithPanel(context, LOGIN)
    await pairPanel(panel)
    await panel.getByRole('button', { name: 'Vault', exact: true }).click()
    await panel.getByRole('tab', { name: 'Passwords' }).click()
    await panel.getByRole('button', { name: /GitHub/ }).click()

    await expect(panel.getByRole('button', { name: 'Show Password' })).toBeVisible()
    await expect(panel.getByText('Authenticator code')).toBeVisible()
    await expect(panel.getByText(/^\d{6}$/)).toBeVisible()
    await panel.screenshot({ path: 'e2e/screenshots/vault-item.png' })
  })

  test('Share on an item opens Share in the desktop, and the secret stays there', async () => {
    ;({ context, gateway } = await launch('ok'))
    const { panel } = await pageWithPanel(context, LOGIN)
    await pairPanel(panel)
    await panel.getByRole('button', { name: 'Vault', exact: true }).click()
    await panel.getByRole('tab', { name: 'Passwords' }).click()
    await panel.getByRole('button', { name: /GitHub/ }).click()
    await expect(panel.getByRole('button', { name: 'Show Password' })).toBeVisible()

    await panel.getByRole('button', { name: 'Share', exact: true }).click()
    await expect(panel.getByRole('status')).toHaveText(/Opened in Off Grid AI Desktop/)
    await panel.screenshot({
      path: 'e2e/screenshots/vault-share-opened.png',
      animations: 'disabled'
    })
  })

  test('an open item closes when the desktop locks the vault', async () => {
    // Review finding: a lock from the desktop left the open password on screen.
    ;({ context, gateway } = await launch('ok'))
    const { panel } = await pageWithPanel(context, LOGIN)
    await pairPanel(panel)
    await panel.getByRole('button', { name: 'Vault', exact: true }).click()
    await panel.getByRole('tab', { name: 'Passwords' }).click()
    await panel.getByRole('button', { name: /GitHub/ }).click()
    await expect(panel.getByRole('button', { name: 'Show Password' })).toBeVisible()

    // The desktop locks (its timer, or the user there).
    await gateway!.desktop.lockVault()
    await expect(panel.getByRole('button', { name: 'Show Password' })).toBeHidden({
      timeout: 8_000
    })
    await expect(panel.getByText(/vault is locked/)).toBeVisible()
  })

  test('a fill the desktop refuses stays on the item and says why', async () => {
    ;({ context, gateway } = await launch('ok'))
    const { page, panel } = await pageWithPanel(context, LOGIN)
    await pairPanel(panel)
    await panel.getByRole('button', { name: 'Vault', exact: true }).click()
    await panel.getByRole('tab', { name: 'Passwords' }).click()
    await panel.getByRole('button', { name: /GitHub/ }).click()
    await panel.getByRole('button', { name: 'Fill on this page' }).click()

    await expect(panel.getByRole('status')).toBeVisible()
    await expect(panel.getByRole('button', { name: 'Fill on this page' })).toBeVisible()
    await expect(page.getByLabel('Password')).toHaveValue('')
    await panel.screenshot({ path: 'e2e/screenshots/vault-fill-refused.png' })
  })

  test('adds a login with a generated password', async () => {
    ;({ context, gateway } = await launch('ok'))
    const { panel } = await pageWithPanel(context, LOGIN)
    await pairPanel(panel)
    await panel.getByRole('button', { name: 'Vault', exact: true }).click()
    await panel.getByRole('button', { name: 'Add login' }).click()

    await panel.getByLabel('Name', { exact: true }).fill('New demo account')
    await panel.getByLabel('Website').fill('https://new.example.test')
    await panel.getByLabel('Username', { exact: true }).fill('sam@offgrid.test')
    // The password box is masked, with an eye; generating shows what was made.
    await expect(panel.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'password')
    // Every field Desktop stores: a one-time code secret, a folder and a favorite.
    await expect(panel.getByLabel('One-time code secret', { exact: true })).toHaveCount(1)
    await expect(panel.getByLabel('Folder', { exact: true })).toHaveCount(1)
    await expect(panel.getByRole('switch', { name: 'Favorite' })).toHaveCount(1)
    await panel.getByRole('button', { name: 'Generate password' }).click()
    await expect(panel.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'text')
    await panel.getByRole('button', { name: 'Hide Password' }).click()
    await expect(panel.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'password')
    await expect(panel.getByLabel(/^Strength:/)).toBeVisible()
    await panel.screenshot({ path: 'e2e/screenshots/vault-new-login.png' })
    await panel.getByRole('button', { name: 'Save' }).click()

    await expect(panel.getByRole('list', { name: 'Vault items' })).toContainText('New demo account')
  })

  test('the generator fills a sign-up form', async () => {
    ;({ context, gateway } = await launch('ok'))
    const { page, panel } = await pageWithPanel(context, SIGNUP)
    await pairPanel(panel)
    await panel.getByRole('button', { name: 'Vault', exact: true }).click()
    await expect(panel.getByRole('list', { name: 'Vault items' })).toBeVisible()
    await expect(
      panel.getByRole('list', { name: 'Vault items' }).getByRole('button').first()
    ).toBeVisible()
    await panel.waitForTimeout(800) // the list slides into place; the picture waits for it
    await panel.screenshot({ path: 'e2e/screenshots/vault-generate-button.png' })
    await panel.getByRole('button', { name: 'Generate', exact: true }).click()

    await expect(panel.getByRole('button', { name: 'Use on this page' })).toBeEnabled()
    const generated = await panel.getByLabel('Generated password').textContent()
    await panel.getByRole('button', { name: 'Use on this page' }).click()
    const generator = panel.getByRole('region', { name: 'Password generator' })
    // (The generated password is an <output>, which is also a status role.)
    await expect(generator.getByText(/Filled into the new-password fields/)).toBeVisible()
    await expect(page.getByLabel('New password')).toHaveValue(generated ?? '')
    await expect(page.getByLabel('Confirm password')).toHaveValue(generated ?? '')
    await expect(page.getByLabel('Email')).toHaveValue('')
    await panel.screenshot({ path: 'e2e/screenshots/vault-generator.png' })

    // The same password starts a new login, ready to name and save.
    await panel.getByRole('button', { name: 'Save as login' }).click()
    await expect(panel.getByLabel('Password', { exact: true })).toHaveValue(generated ?? '')
    await panel.getByLabel('Name', { exact: true }).fill('Made in the generator')
    await panel.getByLabel('Website').fill('https://made.example.test')
    await panel.getByRole('button', { name: 'Save' }).click()
    await expect(panel.getByRole('list', { name: 'Vault items' })).toContainText(
      'Made in the generator'
    )
  })

  test('the key icon suggests a strong password on a sign-up form, fills it and offers to save it', async () => {
    const port = Number(process.env.OFFGRID_VAULT_E2E_PORT ?? 7878)
    gateway = await startStubGateway('ok', port)
    ;({ context } = await launch(null, { grantAllSites: true }))
    const { page, panel } = await pageWithPanel(
      context,
      `http://127.0.0.1:${port}/pages/signup.html`
    )
    if (port !== 7878) {
      await panel.getByLabel('Desktop address').fill(gateway.url)
      await panel.getByRole('button', { name: 'Save address' }).click()
      await expect(panel.getByText('Address saved. Check the link above, or pair.')).toBeVisible()
    }
    await pairPanel(panel)
    await panel.getByRole('button', { name: 'Vault', exact: true }).click()
    await expect(panel.getByRole('list', { name: 'Vault items' })).toBeVisible()
    await page.reload()

    const email = page.getByLabel('Email')
    const fresh = page.getByLabel('New password')
    const confirm = page.getByLabel('Confirm password')
    await email.fill('sam@offgrid.test')

    // Focusing the new-password box opens the suggestion under it.
    await fresh.click()
    await expect.poll(() => locateInShadow(page, 'button', 'Fill')).not.toBeNull()
    await expect
      .poll(() => locateInShadow(page, 'StaticText', 'Generating in Desktop...'))
      .toBeNull()
    await page.screenshot({ path: 'e2e/screenshots/inline-suggest.png' })

    // From the keyboard alone: ArrowDown moves into the menu, Enter on Fill fills both boxes.
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await expect(fresh).not.toHaveValue('')
    const first = await fresh.inputValue()
    expect(first).toHaveLength(20)
    expect(first).toMatch(/[A-Z]/)
    expect(first).toMatch(/[a-z]/)
    expect(first).toMatch(/[0-9]/)
    expect(first).toMatch(/[^A-Za-z0-9]/)
    await expect(confirm).toHaveValue(first)
    await expect(email).toHaveValue('sam@offgrid.test')

    // Customize: shorter and without symbols, then fill again.
    await confirm.click()
    await expect.poll(() => locateInShadow(page, 'button', 'Customize\u2026')).not.toBeNull()
    await pressInShadow(page, 'button', 'Customize\u2026')
    await expect.poll(() => locateInShadow(page, 'StaticText', 'Length: 20')).not.toBeNull()
    // Each change makes a new Desktop request and rebuilds the menu. Wait for its public
    // result before locating the next button, whose position changes during generation.
    for (const length of [16, 12, 8]) {
      await pressInShadow(page, 'button', 'Shorter')
      await expect
        .poll(() => locateInShadow(page, 'StaticText', `Length: ${length}`))
        .not.toBeNull()
      await expect
        .poll(() => locateInShadow(page, 'StaticText', 'Generating in Desktop...'))
        .toBeNull()
    }
    await pressInShadow(page, 'button', 'Symbols')
    await expect
      .poll(() => locateInShadow(page, 'StaticText', 'Generating in Desktop...'))
      .toBeNull()
    await page.screenshot({ path: 'e2e/screenshots/inline-suggest-customize.png' })
    await pressInShadow(page, 'button', 'Fill')
    await expect(fresh).not.toHaveValue(first)
    const custom = await fresh.inputValue()
    expect(custom).toHaveLength(8)
    expect(custom).toMatch(/^[A-Za-z0-9]+$/)
    await expect(confirm).toHaveValue(custom)

    // Submitting the generated password offers to save it; Save puts it in the vault.
    await page.getByRole('button', { name: 'Create account' }).click()
    const card = await offerCard(page)
    await page.screenshot({ path: 'e2e/screenshots/inline-save-offer.png' })
    await card.getByRole('button', { name: 'Save' }).click()
    await expect(card.getByText('Saved to your Off Grid AI vault.')).toBeVisible()

    // "View saved logins for this site" opens the vault searched for this site.
    await fresh.click()
    await expect
      .poll(() => locateInShadow(page, 'button', 'View saved logins for this site'))
      .not.toBeNull()
    await pressInShadow(page, 'button', 'View saved logins for this site')
    const vault = panel.getByRole('region', { name: 'Vault' })
    await expect(vault.getByLabel('Search vault')).toHaveValue('127.0.0.1')
    await expect(vault.getByRole('list', { name: 'Vault items' })).toContainText('sam@offgrid.test')
  })

  test('a saved card is offered in the card box and fills the payment form', async () => {
    ;({ context, gateway } = await launch('ok', { grantAllSites: true }))
    const { page, panel } = await pageWithPanel(context, PAYMENT)
    await pairPanel(panel)
    await page.reload()
    await page.getByLabel('Card number').click()
    const picker = await pickerFrame(page, 'Search saved cards')
    await expect(picker.getByRole('option')).toContainText('1111')
    await page.screenshot({ path: 'e2e/screenshots/inline-card-list.png' })
    await picker.getByRole('option').first().click()
    await expect(page.getByLabel('Card number')).toHaveValue(/4111/)
    await expect(page.getByLabel('Name on card')).toHaveValue('Sam Demo')
    await expect(page.getByLabel('Expiry')).toHaveValue(/^12/)
    await expect(page.getByLabel('Security code')).toHaveValue('123')
    await page.screenshot({ path: 'e2e/screenshots/inline-card-filled.png' })
  })

  test('a new card is offered for saving, a changed one for updating, a saved one not', async () => {
    ;({ context, gateway } = await launch('ok', { grantAllSites: true }))
    const { page, panel } = await pageWithPanel(context, PAYMENT)
    await pairPanel(panel)
    const pay = async (expiry: string) => {
      await page.reload()
      await page.getByLabel('Name on card').fill('Sam Demo')
      await page.getByLabel('Card number').fill('5555 5555 5555 4444')
      await page.getByLabel('Expiry').fill(expiry)
      await page.getByLabel('Security code').fill('321')
      await page.getByLabel('Security code').press('Enter')
    }
    await pay('11/30')
    const offer = await offerCard(page)
    await expect(offer.getByText('Save this card to your Off Grid AI vault?')).toBeVisible()
    await page.screenshot({ path: 'e2e/screenshots/inline-card-save.png' })
    await offer.getByRole('button', { name: 'Save' }).click()
    await expect(offer.getByText('Saved to your Off Grid AI vault.')).toBeVisible()

    await pay('11/30')
    await page.waitForTimeout(1_500)
    expect(page.frames().some((f) => f.url().includes('/src/offer/'))).toBe(false)

    await pay('11/33')
    const update = await offerCard(page)
    await expect(update.getByRole('button', { name: 'Update' })).toBeVisible()
    await page.screenshot({ path: 'e2e/screenshots/inline-card-update.png' })
    await update.getByRole('button', { name: 'Update' }).click()
    await expect(update.getByText('Saved to your Off Grid AI vault.')).toBeVisible()
  })

  test('a card processor frame gets the list under it, and its card is offered for saving', async () => {
    ;({ context, gateway } = await launch('ok', { grantAllSites: true }))
    const box = (name: string, token: string) =>
      `<body style="margin:0"><input aria-label="${name}" autocomplete="${token}" style="width:95%;font-size:16px"></body>`
    await context.route('https://js.stripe.com/**', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: route.request().url().includes('number')
          ? box('Framed number', 'cc-number')
          : box('Framed expiry', 'cc-exp')
      })
    )
    await context.route('**/pages/processor.html', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><title>Synthetic checkout</title><h1>Pay for your order</h1>
          <iframe title="number" src="https://js.stripe.com/v3/number.html" width="320" height="32"></iframe>
          <iframe title="expiry" src="https://js.stripe.com/v3/expiry.html" width="320" height="32"></iframe>
          <p><button type="button">Pay now</button></p>`
      })
    )
    const { page, panel } = await pageWithPanel(
      context,
      'http://127.0.0.1:7878/pages/processor.html'
    )
    await pairPanel(panel)
    await page.reload()
    const number = page.frameLocator('iframe[title=number]').getByLabel('Framed number')
    const expiry = page.frameLocator('iframe[title=expiry]').getByLabel('Framed expiry')
    await number.click()
    const picker = await pickerFrame(page, 'Search saved cards')
    await page.screenshot({ path: 'e2e/screenshots/inline-card-framed.png' })
    await picker.getByRole('option').first().click()
    await expect(number).toHaveValue(/4111/)
    await expect(expiry).toHaveValue(/^12/)

    await number.fill('5555 5555 5555 4444')
    await expiry.fill('11/30')
    await page.getByRole('button', { name: 'Pay now' }).click()
    const offer = await offerCard(page)
    await offer.getByRole('button', { name: 'Save' }).click()
    await expect(offer.getByText('Saved to your Off Grid AI vault.')).toBeVisible()
  })

  test('a typed login is offered for saving, and not again once it is saved', async () => {
    ;({ context, gateway } = await launch('ok', { grantAllSites: true }))
    const { page, panel } = await pageWithPanel(context, SIGNUP)
    await pairPanel(panel)
    await panel.getByRole('button', { name: 'Vault', exact: true }).click()
    await expect(panel.getByRole('list', { name: 'Vault items' })).toBeVisible()
    const signUp = async () => {
      await page.reload()
      await page.getByLabel('Email').fill('typed@offgrid.test')
      await page.getByLabel('New password').fill('typed-by-hand-1')
      await page.getByLabel('Confirm password').fill('typed-by-hand-1')
      // Enter submits the form: the vault's own field UI can sit over the button and take a click.
      await page.getByLabel('Confirm password').press('Enter')
    }
    await signUp()
    const card = await offerCard(page)
    await card.getByRole('button', { name: 'Save' }).click()
    await expect(card.getByText('Saved to your Off Grid AI vault.')).toBeVisible()

    // Desktop has it now: the same login submitted again is not offered.
    await signUp()
    await page.waitForTimeout(600)
    expect(page.frames().some((f) => f.url().includes('/src/offer/'))).toBe(false)
  })

  test('security check flags the reused demo passwords', async () => {
    ;({ context, gateway } = await launch('ok'))
    const { panel } = await pageWithPanel(context, LOGIN)
    await pairPanel(panel)
    await panel.getByRole('button', { name: 'Vault', exact: true }).click()
    await expect(panel.getByRole('list', { name: 'Vault items' })).toBeVisible()
    await panel.getByRole('button', { name: 'Vault tools' }).click()
    await panel.getByRole('menuitem', { name: 'Security check' }).click()
    await expect(panel.getByLabel('Security score')).toBeVisible()
    await expect(panel.getByText(/Same password, group 1/)).toBeVisible()
    await panel.screenshot({ path: 'e2e/screenshots/vault-security.png' })
  })

  test('Desktop owns new chats and lists them beside existing Desktop chats', async () => {
    ;({ context, gateway } = await launch('ok'))
    const { panel } = await pageWithPanel(context, LOGIN)
    await pairPanel(panel)
    // The new chat is created by Desktop.
    await panel.getByRole('textbox', { name: 'Message' }).fill('Plan a weekend in Lisbon')
    await panel.getByRole('button', { name: 'Send' }).click()
    await expect(panel.getByRole('button', { name: 'Send' })).toBeVisible()

    // The desktop received the browser's chat.
    await expect
      .poll(async () => (await gateway!.desktop.conversations()).map((c) => c.title))
      .toContain('Plan a weekend in Lisbon')

    // And its chats are in this panel's history, without reopening it.
    await panel.getByRole('button', { name: 'Chat history' }).click()
    const drawer = panel.getByRole('dialog', { name: 'Chat history' })
    await expect(drawer.getByText('Trip notes (from desktop, demo)')).toBeVisible()
    await expect(drawer.getByText('Desktop', { exact: true })).toBeVisible()
    await expect(drawer.getByText('Plan a weekend in Lisbon')).toBeVisible()
    await panel.screenshot({ path: 'e2e/screenshots/history-desktop-chat.png' })
  })
  test('imports a CSV through Desktop and points export to Desktop', async () => {
    ;({ context, gateway } = await launch('ok'))
    const { panel } = await pageWithPanel(context, LOGIN)
    await pairPanel(panel)
    await panel.getByRole('button', { name: 'Vault', exact: true }).click()
    await expect(panel.getByRole('list', { name: 'Vault items' })).toBeVisible()
    await panel.getByRole('button', { name: 'Vault tools' }).click()
    await panel.getByRole('menuitem', { name: 'Import and export' }).click()
    await panel.getByLabel('LastPass CSV').setInputFiles({
      name: 'synthetic-logins.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        'url,username,password,totp,extra,name,grouping,fav\nhttps://demo.test,synthetic-user,synthetic-secret,,,Imported demo,Work,0\nhttps://favorite.test,synthetic-user,synthetic-secret,SECRET,,Favorite demo,,1\nhttps://empty.test,,,,,Empty,,0'
      )
    })
    await expect(panel.getByRole('status')).toHaveText(
      'Imported 2 items. Skipped 1: 1 had no username or password.'
    )
    await expect(
      panel.getByText(
        'Export your vault from Off Grid AI Desktop. It saves an encrypted KDBX file.'
      )
    ).toBeVisible()
    await expect(panel.getByRole('button', { name: /Export/ })).toHaveCount(0)
    await panel.getByRole('button', { name: 'Back' }).click()
    await expect(panel.getByRole('list', { name: 'Vault items' })).toContainText('Imported demo')
    await expect(panel.getByRole('list', { name: 'Vault items' })).toContainText('Favorite demo')
  })
})
