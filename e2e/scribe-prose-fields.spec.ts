import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import type { StubGateway } from './fixtures/gateway'
import { locateInShadow } from './fixtures/closed-shadow'
import { openScribePage, rewriteFromMenu, scribeLoaded, selectIn } from './fixtures/scribe'

// Where Scribe appears, on the built extension, on pages that copy real markup
// (docs/SCRIBE_PROSE_FIELDS.md). Scribe's bundle loads into a page only once a box it helps in
// gets focus, so a page where every box is form data, a search, a rename or a grid never gets it.
// Each page with a prose box of its own focuses that box last, to show the watcher was running.

let context: BrowserContext
let gateway: StubGateway | null

test.afterEach(async () => {
  await context?.close()
  await gateway?.close()
})

async function open(file: string): Promise<{ page: Page; panel: Page }> {
  const opened = await openScribePage(file)
  ;({ context, gateway } = opened)
  return opened
}

/** Go into each box and type, as a person tabbing through the form would. By focus, not a click:
 *  on a login form the vault's own button sits over the field's end. */
async function fillEach(page: Page, boxes: readonly string[]): Promise<void> {
  for (const box of boxes) {
    await page.locator(box).focus()
    await page.keyboard.type(' teh')
  }
}

const badge = (page: Page, name: string) => () => locateInShadow(page, 'button', name)

test('a checkout: no Scribe in names, addresses, phone, email or card; help in the order note', async () => {
  const { page } = await open('checkout.html')
  await fillEach(page, [
    '#email',
    '#TextField0',
    '#TextField1',
    '#TextField2',
    '#TextField3',
    '#TextField5',
    '#TextField6',
    '#TextField7',
    '#number',
    '#name'
  ])
  expect(await scribeLoaded(context, 'checkout.html')).toBe(false)

  await page.getByRole('textbox', { name: 'Add a note to your order' }).click()
  await page.keyboard.type('Please leave it by the door. I will recieve it later.')
  await expect.poll(badge(page, '1 writing issue')).not.toBeNull()
})

test('a login form: no Scribe in the username or the password', async () => {
  const { page } = await open('login.html')
  await fillEach(page, ['[name=username]', '[name=password]'])
  expect(await scribeLoaded(context, 'login.html')).toBe(false)
})

test('a docs site: no Scribe in search, filter, jump or address boxes; help in feedback', async () => {
  const { page } = await open('search.html')
  await fillEach(page, ['#site-search', '#docsearch', '#filter', '#jump', '#url'])
  expect(await scribeLoaded(context, 'search.html')).toBe(false)

  await page.getByRole('textbox', { name: 'Was this page helpful? Tell us more' }).click()
  await page.keyboard.type('The exampel is out of date.')
  await expect.poll(badge(page, '1 writing issue')).not.toBeNull()
})

test('a sheet: no Scribe in cells, the formula bar or a long-text cell', async () => {
  const { page } = await open('sheets.html')
  await fillEach(page, ['#cell-editor', '#t-formula-bar-input', '#airtable-long-text'])
  expect(await scribeLoaded(context, 'sheets.html')).toBe(false)
})

test('rename boxes: no Scribe in a Notion title, Drive rename or Trello card title', async () => {
  const { page } = await open('rename.html')
  await fillEach(page, ['[data-content-editable-leaf]', '#drive-rename', '.mod-card-back-title'])
  expect(await scribeLoaded(context, 'rename.html')).toBe(false)

  await page.getByRole('textbox', { name: 'Comment' }).click()
  await page.keyboard.type('We will recieve it on Friday.')
  await expect.poll(badge(page, '1 writing issue')).not.toBeNull()
})

test('Rewrite with Off Grid AI still rewrites a selection in a rename box', async () => {
  const { page, panel } = await open('rename.html')
  await expect(page.getByRole('button', { name: 'OK' })).toBeDisabled()
  await selectIn(page, '#drive-rename', 'Q3', 'draft')
  await rewriteFromMenu(context, 'rename.html')

  await panel.bringToFront()
  // The selection only, not the file's extension.
  await expect(panel.getByRole('textbox', { name: 'Text to check' })).toHaveValue(
    'Q3 board report draft'
  )
  const replace = panel.getByRole('button', { name: /Replace/ })
  await expect(replace).toBeEnabled()
  await replace.click()
  // Written into the rename box as an edit the page hears: Drive's OK turns on.
  await expect(page.getByRole('button', { name: 'OK' })).toBeEnabled()
  expect(await page.locator('#drive-rename').inputValue()).toMatch(/\.docx$/)
})

test('Gmail: help in the subject line and the body, not the recipients', async () => {
  const { page } = await open('gmail.html')
  await fillEach(page, ['[aria-label="To recipients"]'])
  expect(await scribeLoaded(context, 'gmail.html')).toBe(false)

  const subject = page.getByRole('textbox', { name: 'Subject' })
  await subject.fill('')
  await subject.click()
  await page.keyboard.type('What we recieve')
  await expect.poll(badge(page, '1 writing issue')).not.toBeNull()

  // In the body, a selection gets Scribe's Rewrite chip.
  await page.getByRole('textbox', { name: 'Message Body' }).click()
  await selectIn(page, '[aria-label="Message Body"]', 'We get specific', 'held to.')
  await page.mouse.up()
  await expect.poll(() => locateInShadow(page, 'button', 'Rewrite selection')).not.toBeNull()
})

test('chat composers: help as the message is typed, though each starts one line tall', async () => {
  const { page } = await open('chat.html')
  // A different count in each, so the badge read belongs to the box just typed in.
  const typed = [
    ['[aria-label="Message #general"]', 'Yes, I will recieve them.', '1 writing issue'],
    ['#prompt-textarea', 'Yes, I will recieve them tomorow.', '2 writing issues'],
    ['textarea', 'I will recieve the reprot tomorow.', '3 writing issues']
  ] as const
  for (const [composer, text, issues] of typed) {
    await page.locator(composer).click()
    await page.keyboard.type(text)
    await expect.poll(badge(page, issues)).not.toBeNull()
  }
})
