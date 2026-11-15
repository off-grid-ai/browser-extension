import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { type StubGateway } from './fixtures/gateway'
import { launch, pageWithPanel, pairPanel } from './fixtures/extension'
import { locateInShadow, pickerFrame, pressInShadow } from './fixtures/closed-shadow'

// The saved-logins picker on a sign-in field has its own search box. The picker is our
// extension page in a frame, so a hostile page (it prints what it got) neither reads the
// logins nor hears the search. Demo data only: 13 synthetic logins imported for the stub
// site, beside the seeded one.

const SNOOP = 'http://127.0.0.1:7878/pages/login-snoop.html'
const SITE = 'http://127.0.0.1:7878'
const DEMO = [
  ['Demo shop admin', 'ops@shop.example.test'],
  ['Demo shop buyer', 'buyer@shop.example.test'],
  ['Demo forum', 'reader@forum.example.test'],
  ['Demo forum mod', 'mod@forum.example.test'],
  ['Demo mail', 'sam@mail.example.test'],
  ['Demo bank', 'sam.demo'],
  ['Demo cloud', 'root@cloud.example.test'],
  ['Demo cloud billing', 'billing@cloud.example.test'],
  ['Demo wiki', 'editor@wiki.example.test'],
  ['Demo chat', 'sam@chat.example.test'],
  ['Demo photos', 'sam@photos.example.test'],
  ['Demo tickets', 'support@tickets.example.test'],
  ['Demo maps', 'sam@maps.example.test']
] as const

/** The frame reports its new height a frame after it redraws; let the box follow first. */
const settled = (page: Page) => page.waitForTimeout(300)

async function importDemoLogins(panel: Page): Promise<void> {
  await panel.getByRole('button', { name: 'Vault', exact: true }).click()
  await expect(panel.getByRole('list', { name: 'Vault items' })).toBeVisible()
  await panel.getByRole('button', { name: 'Vault tools' }).click()
  await panel.getByRole('menuitem', { name: 'Import and export' }).click()
  const rows = DEMO.map(([name, user], i) => `${SITE},${user},synthetic-${i},,,${name} (demo),,0`)
  await panel.getByLabel('LastPass CSV').setInputFiles({
    name: 'synthetic-logins.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(['url,username,password,totp,extra,name,grouping,fav', ...rows].join('\n'))
  })
  await expect(panel.getByRole('status')).toHaveText(/^Imported 13 items/)
  await panel.getByRole('button', { name: 'Back' }).click()
}

test.describe('login picker search', () => {
  let context: BrowserContext
  let gateway: StubGateway | null

  test.afterEach(async () => {
    await context?.close()
    await gateway?.close()
  })

  test('searches by site and username, fills from the keyboard, and the page hears none of it', async () => {
    ;({ context, gateway } = await launch('ok'))
    const { page, panel } = await pageWithPanel(context, SNOOP)
    await pairPanel(panel)
    await importDemoLogins(panel)
    await page.reload()
    const user = page.getByLabel('Username')
    const activeTag = () => page.evaluate(() => document.activeElement?.tagName)

    // Focusing the field shows the picker without taking the field away: typing there is
    // still the person's own.
    await user.click()
    let picker = await pickerFrame(page)
    const search = picker.getByRole('combobox', { name: 'Search saved logins' })
    await expect(search).toHaveAttribute('placeholder', 'Search 14 logins')
    await expect(picker.getByRole('option')).toHaveCount(14)
    expect(await activeTag()).toBe('INPUT')
    await settled(page)
    await page.screenshot({ path: 'e2e/screenshots/login-picker-open.png' })

    // ArrowDown from the field moves into the search box.
    await page.keyboard.press('ArrowDown')
    await expect(search).toBeFocused()
    expect(await activeTag()).toBe('OFFGRID-VAULT')

    // Site and username both match, as typed.
    await page.evaluate(() => ((window as { lookFor?: string }).lookFor = 'forum'))
    await page.keyboard.type('forum')
    await expect(picker.getByRole('option')).toHaveCount(2)
    await page.keyboard.press('Backspace')
    await page.keyboard.press('Backspace')
    await page.keyboard.press('Backspace')
    await page.keyboard.press('Backspace')
    await page.keyboard.press('Backspace')
    await page.evaluate(() => ((window as { lookFor?: string }).lookFor = 'cloud'))
    await page.keyboard.type('cloud')
    const options = picker.getByRole('option')
    await expect(options).toHaveCount(2)
    await expect(options.nth(0)).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('ArrowDown')
    await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true')
    await expect(options.nth(1)).toContainText('billing@cloud.example.test')
    await settled(page)
    await page.screenshot({ path: 'e2e/screenshots/login-picker-search.png' })

    // Nothing the page has: no keys, no search text, only the frame's height messages.
    const seen = page.getByLabel('What this page saw')
    await expect(seen).toContainText('card shadowRoot readable: false')
    await expect(seen).toContainText('keys and input outside the form: []')
    await expect(seen).toContainText('text typed outside the form: ""')
    await expect(seen).toContainText("looked-for text in this page's DOM: false")
    await expect(seen).toContainText('looked-for text in anything heard: false')
    await expect(seen).toContainText(/^frames read: \[("blocked",?)*\]$/m)
    await expect(seen).not.toContainText('billing@cloud.example.test')

    // Enter fills the highlighted login, the picker closes, and the field has focus back.
    await page.keyboard.press('Enter')
    await expect(user).toHaveValue('billing@cloud.example.test')
    await expect(page.getByLabel('Password')).toHaveValue('synthetic-7')
    await expect.poll(() => page.frames().some((f) => f.url().includes('/src/picker/'))).toBe(false)
    await expect(user).toBeFocused()

    // The key icon opens it again with focus straight in the search box. A search that
    // matches nothing says so in one line.
    await user.fill('')
    await pressInShadow(page, 'button', 'Fill from Off Grid AI vault')
    picker = await pickerFrame(page)
    await expect(picker.getByRole('combobox', { name: 'Search saved logins' })).toBeFocused()
    await page.keyboard.type('nothing-like-this')
    await expect(picker.getByRole('status')).toHaveText('No saved login matches.')
    await expect(picker.getByRole('option')).toHaveCount(0)
    await settled(page)
    await page.screenshot({ path: 'e2e/screenshots/login-picker-no-match.png' })

    // Esc closes it, fills nothing, and gives the field focus back. The page's own field
    // never got a key of the search.
    await page.keyboard.press('Escape')
    await expect.poll(() => page.frames().some((f) => f.url().includes('/src/picker/'))).toBe(false)
    await expect(user).toBeFocused()
    await expect(user).toHaveValue('')
    expect(await locateInShadow(page, 'button', 'Fill from Off Grid AI vault')).not.toBeNull()
  })

  test('draws in light as well as dark', async () => {
    ;({ context, gateway } = await launch('ok'))
    const { page, panel } = await pageWithPanel(context, SNOOP)
    await pairPanel(panel)
    await importDemoLogins(panel)
    await page.emulateMedia({ colorScheme: 'light' })
    await page.reload()
    await page.getByLabel('Username').click()
    const picker = await pickerFrame(page)
    // Same order as above: the list has loaded before ArrowDown, and the search box holds
    // focus before typing, or the keys can land in the page's field instead.
    await expect(picker.getByRole('option')).toHaveCount(14)
    await page.keyboard.press('ArrowDown')
    await expect(picker.getByRole('combobox', { name: 'Search saved logins' })).toBeFocused()
    await page.keyboard.type('demo')
    await expect(picker.getByRole('option')).toHaveCount(14)
    const background = await picker
      .locator('body')
      .evaluate(() => getComputedStyle(document.body).color)
    expect(background).toBe('rgb(10, 10, 10)')
    await settled(page)
    await page.screenshot({ path: 'e2e/screenshots/login-picker-light.png' })
  })
})
