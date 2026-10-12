import {
  MESSAGE_SOURCE,
  type Envelope,
  type InventoryResult
} from '../src/shared/messaging/contracts'
import { validateInventory } from '../src/shared/bridge/media-validation'
import { readFileSync } from 'node:fs'
import { test, expect, type BrowserContext, type Locator, type Page } from '@playwright/test'
import { launch, openPanel, pageWithPanel, send } from './fixtures/extension'

// Against Off Grid AI Desktop with a fresh synthetic profile: the real gateway, encrypted
// bridge, settings and vault stores. The model may be a local synthetic HTTP server or a
// configured inference engine. This validates Desktop integration, not model quality. Opt-in:
//
//   OFFGRID_REAL_DESKTOP=1                 run these at all
//   OFFGRID_REAL_PAGES=http://127.0.0.1:N   e2e/fixtures/pages served on another loopback port
//                                          (the desktop holds 7878): synthetic pages only
//   OFFGRID_REAL_VAULT=1                    the desktop's vault holds the demo login for them
//   OFFGRID_REAL_DECIDER=<id>               run the web task as Decision + Reasoning: this
//   OFFGRID_REAL_GROUNDER=<id>              Decision model and Grounding specialist, both set
//                                          from the panel's Tasks pickers
//   OFFGRID_REAL_TASK_MODELS=remote         or use the desktop's remote models for both
//   OFFGRID_REAL_DESKTOP_URL=<url>          gateway of the fresh synthetic Desktop profile
//   OFFGRID_REAL_PROFILE=<dir>              optional synthetic browser profile; default is new
//   OFFGRID_REAL_CHAT_PROMPT=<text>         prompt supported by a synthetic external model
//   OFFGRID_REAL_CHAT_EXPECT=<text>         response from that external model
//   OFFGRID_REAL_MODEL_AUDIT_FILE=<path>    synthetic model HTTP request JSONL (optional)
//
// The Desktop must use a fresh synthetic profile. Never point these tests at a user profile.
// Browser profiles are temporary by default. Only synthetic prompts and pages are used.

test.describe.configure({ mode: 'serial' })
// A hang names the step instead of waiting out a whole test's timeout.
test.use({ actionTimeout: 30_000 })
test.skip(!process.env.OFFGRID_REAL_DESKTOP, 'needs a real Off Grid AI Desktop')

const PAGES = process.env.OFFGRID_REAL_PAGES ?? ''
const PROFILE = process.env.OFFGRID_REAL_PROFILE ?? ''
if (process.env.OFFGRID_REAL_DESKTOP && !process.env.OFFGRID_REAL_DESKTOP_URL) {
  throw new Error('Set OFFGRID_REAL_DESKTOP_URL to a fresh synthetic Desktop gateway.')
}
const DESKTOP = (process.env.OFFGRID_REAL_DESKTOP_URL ?? '').replace(/\/v1\/?$/, '')

let context: BrowserContext
let panel: Page

test.beforeAll(async () => {
  // A fresh browser profile unless an explicit synthetic profile is supplied.
  ;({ context } = await launch(null, { grantAllSites: true, profileDir: PROFILE }))
  panel = await openPanel(context)
  // A kept synthetic profile already paired with this Desktop opens on chat, its address saved.
  const chat = panel.getByRole('textbox', { name: 'Message' })
  const general = panel.getByRole('tab', { name: 'General' })
  await expect(chat.or(general).first()).toBeVisible({ timeout: 30_000 })
  if (process.env.OFFGRID_REAL_DESKTOP_URL && !(await chat.isVisible())) {
    await general.click()
    await panel.getByLabel('Desktop address').fill(`${DESKTOP}/v1`)
    await panel.getByRole('button', { name: 'Save address' }).click()
    await expect(
      panel.getByText('Address saved. Open Desktop settings to check the link or pair.')
    ).toBeVisible()
    await panel.getByRole('tab', { name: 'Desktop' }).click()
  }
})

test.afterAll(async () => {
  await context?.close()
})

test('pairs with the real desktop through its own confirm dialog', async () => {
  test.setTimeout(150_000)
  const chat = panel.getByRole('textbox', { name: 'Message' })
  const pair = panel.getByRole('button', { name: 'Pair with desktop' })
  await expect(chat.or(pair)).toBeVisible({ timeout: 30_000 })
  if (await chat.isVisible()) return
  await pair.click()
  await expect(panel.getByText('Waiting for the desktop')).toBeVisible()
  await panel.screenshot({ path: test.info().outputPath('pairing-challenge.png') })
  // Confirm the matching challenge in the Desktop UI. This test never runs a shell command.
  await expect(chat).toBeVisible({ timeout: 120_000 })
})

const desktopJson = async (path: string): Promise<Record<string, unknown>> =>
  (await (await fetch(`${DESKTOP}${path}`)).json()) as Record<string, unknown>

test('every Settings tab reads the real desktop, with nothing failing to load', async () => {
  test.setTimeout(120_000)
  const real = await desktopJson('/v1/settings')
  await panel.getByRole('button', { name: 'Settings' }).click()
  const screen = panel.getByRole('region', { name: 'Settings' })
  await screen.getByRole('tab', { name: 'Text' }).click()
  await expect(screen.getByLabel('Temperature')).toHaveValue(String(real.temperature))
  await expect(screen.getByLabel('Context window')).toHaveValue(String(real.ctxSize))
  await expect(screen.getByLabel('Thinking budget')).toHaveValue(String(real.reasoningBudget))

  const failure = /did not|not reachable|could not|failed/i
  for (const tab of ['Image', 'Voice', 'Transcription', 'Remote', 'Tasks', 'Tools', 'Connectors']) {
    await screen.getByRole('tab', { name: tab }).click()
    await expect(screen.getByRole('status').filter({ hasText: /Loading/ })).toHaveCount(0, {
      timeout: 20_000
    })
    await expect(screen).not.toContainText(failure)
  }
  // Tasks: the desktop's own pickers, filled from its store.
  await screen.getByRole('tab', { name: 'Tasks' }).click()
  await expect(screen.getByLabel('Web Use browser')).toBeVisible()
  // The picker always shows Desktop's grounding choices; its hint says they are shared, or,
  // with no Computer Use model installed, the way to get one.
  await expect(screen.getByLabel('Grounding specialist model')).toBeVisible()
  await expect(
    screen
      .getByText('Web Use and Computer Use share this model')
      .or(screen.getByText('Install a Computer Use model in Models first'))
  ).toBeVisible()
  // Tools: the desktop's tool list.
  await screen.getByRole('tab', { name: 'Tools' }).click()
  await expect(screen.getByRole('switch').first()).toBeVisible()
  await panel.getByRole('button', { name: 'Back' }).click()
})

test('Models shows what the desktop has installed, with its active model', async () => {
  // The worker answers in the same envelope it is asked in, as the panel's rpc unwraps it.
  const response = await panel.evaluate(
    async (source) =>
      (
        (await chrome.runtime.sendMessage({
          source,
          payload: { type: 'models.inventory' }
        })) as Envelope<InventoryResult> | undefined
      )?.payload ?? null,
    MESSAGE_SOURCE
  )
  expect(response?.ok).toBe(true)
  if (!response?.ok) throw new Error('Desktop inventory is unavailable.')
  const installed = validateInventory(response.value).installed
  expect(installed.length).toBeGreaterThan(0)
  await panel.getByRole('button', { name: 'Chat history' }).click()
  // The drawer's entry; the panel nav also has a Models shortcut since 357775a.
  await panel
    .getByRole('dialog', { name: 'Chat history' })
    .getByRole('button', { name: 'Models', exact: true })
    .click()
  const screen = panel.getByRole('region', { name: 'Models' })
  await expect(screen.getByRole('listitem').first()).toContainText('Active')
  // Every kind's tab loads from the desktop, and no model is listed twice or invented: the
  // tabs together list at most what the desktop has (it also has kinds the panel does not
  // offer, such as video).
  const listed: string[] = []
  for (const tab of await screen.getByRole('tab').all()) {
    await tab.click()
    await expect(screen).not.toContainText(/did not|not reachable/i)
    listed.push(
      ...(await screen.getByRole('listitem').allInnerTexts()).filter((t) => !/^No /.test(t))
    )
  }
  expect(listed.length).toBeGreaterThan(0)
  expect(listed.length).toBeLessThanOrEqual(installed.length)
  expect(new Set(listed).size).toBe(listed.length)
  await panel.getByRole('button', { name: 'Back' }).click()
})

/** Runs body with the desktop's thinking budget at budget, then puts the original back. */
async function withThinkingBudget(budget: number, body: () => Promise<void>): Promise<void> {
  const original = (await desktopJson('/v1/settings')).reasoningBudget
  const set = (reasoningBudget: unknown) =>
    fetch(`${DESKTOP}/v1/settings`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ reasoningBudget })
    })
  try {
    await set(budget)
    await body()
  } finally {
    await set(original)
  }
}

test('chats through Desktop with the thinking budget set in the panel', async () => {
  // The panel saves a budget on Desktop, then starts a real Desktop-owned chat run.
  // The configured model boundary returns the expected synthetic answer. This check verifies
  // setting persistence and the chat roundtrip, not the inference engine's token accounting.
  test.setTimeout(240_000)
  const original = (await desktopJson('/v1/settings')).reasoningBudget
  try {
    await panel.getByRole('button', { name: 'Settings' }).click()
    const screen = panel.getByRole('region', { name: 'Settings' })
    await screen.getByRole('tab', { name: 'Text' }).click()
    await screen.getByLabel('Thinking budget').selectOption('512')
    await expect.poll(async () => (await desktopJson('/v1/settings')).reasoningBudget).toBe(512)
    await panel.getByRole('button', { name: 'Back' }).click()

    await send(
      panel,
      process.env.OFFGRID_REAL_CHAT_PROMPT ??
        'Reply with exactly these three words: hello from OGAD'
    )
    await expect(panel.getByLabel('Off Grid', { exact: true }).last()).toContainText(
      process.env.OFFGRID_REAL_CHAT_EXPECT ?? 'hello from OGAD',
      {
        timeout: 200_000
      }
    )
  } finally {
    // Leave the desktop as it was.
    await fetch(`${DESKTOP}/v1/settings`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ reasoningBudget: original })
    })
  }
})

test('a real Desktop answer remains after reloading the browser panel', async () => {
  await panel.reload()
  await expect(panel.getByLabel('Off Grid', { exact: true }).last()).toContainText(
    process.env.OFFGRID_REAL_CHAT_EXPECT ?? 'hello from OGAD',
    { timeout: 30_000 }
  )
})

test('Regenerate keeps the earlier real Desktop answer available', async () => {
  await panel.getByRole('button', { name: 'Message actions' }).last().click()
  await panel.getByRole('menuitem', { name: 'Regenerate' }).click()
  await expect(panel.getByText('2/2', { exact: true })).toBeVisible({ timeout: 30_000 })
  if (process.env.OFFGRID_REAL_MODEL_AUDIT_FILE) {
    await expect(panel.getByText('Original answer version 2.', { exact: true })).toBeVisible()
  }
  await expect(panel.getByRole('button', { name: 'Stop' })).toHaveCount(0)
  await panel.getByRole('button', { name: 'Previous answer' }).click()
  await expect(panel.getByText('1/2', { exact: true })).toBeVisible()
  await expect(panel.getByLabel('Off Grid', { exact: true }).last()).toContainText(
    process.env.OFFGRID_REAL_CHAT_EXPECT ?? 'hello from OGAD'
  )
})

test('the selected older answer reaches the Desktop model after reloading the panel', async () => {
  const auditFile = process.env.OFFGRID_REAL_MODEL_AUDIT_FILE
  test.skip(!auditFile, 'needs the synthetic model HTTP request audit')
  await panel.reload()
  await expect(panel.getByText('Original answer version 1.', { exact: true })).toBeVisible()
  await send(panel, 'Add a later turn.')
  await expect(panel.getByLabel('Off Grid', { exact: true }).last()).toContainText(
    'The later answer will be removed by the edit.'
  )
  const requests = readFileSync(auditFile!, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as { event: string; prompt?: string; messages?: unknown[] })
  const messages = requests
    .filter((entry) => entry.event === 'request' && entry.prompt === 'Add a later turn.')
    .at(-1)?.messages
  expect(messages).toContainEqual({ role: 'assistant', content: 'Original answer version 1.' })
  expect(messages).not.toContainEqual({ role: 'assistant', content: 'Original answer version 2.' })
})

test('a desktop web task runs in a tab of this browser, driven through the extension', async () => {
  // The real loop: the model calls the desktop's web_use, the desktop plans the task and drives
  // a tab here over the live link (page path: the extension answers its Playwright tools in
  // the page). Needs Pro on the desktop (web_use is a Pro tool).
  // The desktop plans the task with thinking on, inside the user's budget: bounded here so a
  // CPU-only machine finishes in minutes.
  test.skip(!PAGES, 'needs the synthetic pages on loopback')
  // CPU-only machines with three task models swap them per step: minutes each.
  test.setTimeout(2_400_000)
  await withThinkingBudget(512, webTask)
  expect(context.pages().some((page) => page.url().startsWith(`${PAGES}/shop.html`))).toBe(true)
})

async function webTask(): Promise<void> {
  // The chat before may still be finishing its answer; a reply that never ends is a bug.
  await expect(panel.getByRole('button', { name: 'Stop' })).toHaveCount(0, { timeout: 180_000 })
  // Nothing left open from before (a menu's backdrop takes every click).
  await panel.keyboard.press('Escape')
  await panel.getByRole('button', { name: 'Settings' }).click()
  const screen = panel.getByRole('region', { name: 'Settings' })
  await screen.getByRole('tab', { name: 'Tasks' }).click()
  const target = screen.getByLabel('Web Use browser')
  const original = await target.inputValue()
  const strategy = screen.getByLabel('Web Use model strategy')
  const originalStrategy = await strategy.inputValue()
  try {
    await target.selectOption('default_browser')
    await chooseDecisionPlusReasoning(screen)
    await expect(screen.getByText(/^On\. Web tasks from Off Grid AI Desktop/)).toBeVisible({
      timeout: 120_000
    })
    await panel.getByRole('button', { name: 'Back' }).click()

    // Agent is on by default once the model reports tool calling; turn it on when it is not.
    if (!(await panel.getByRole('button', { name: 'Remove Agent' }).isVisible())) {
      await panel.getByRole('button', { name: 'Add' }).click()
      await panel.getByRole('menuitemcheckbox', { name: /Agent/ }).click()
    }
    await expect(panel.getByRole('button', { name: 'Remove Agent' })).toBeVisible()
    await send(
      panel,
      // Said as a person would, not naming the tool: Agent mode must take the tab by itself.
      `Open ${PAGES}/shop.html and tell me the main heading on that page.`
    )
    // The desktop opened its own tab here and read the page through the extension.
    await expect
      .poll(() => context.pages().some((p) => p.url().startsWith(`${PAGES}/shop.html`)), {
        timeout: 2_000_000
      })
      .toBe(true)
    await expect(panel.getByLabel('Off Grid', { exact: true }).last()).toContainText(
      /Synthetic Outfitters/i,
      {
        timeout: 2_000_000
      }
    )
  } finally {
    await panel.getByRole('button', { name: 'Settings' }).click()
    await screen.getByRole('tab', { name: 'Tasks' }).click()
    await screen.getByLabel('Web Use browser').selectOption(original)
    await screen.getByLabel('Web Use model strategy').selectOption(originalStrategy)
  }
}

/** Decision + Reasoning: the chat model reasons, the Decision model picks, the specialist grounds. */
/** A picker's first remote model (a model on one of the desktop's remote servers). */
async function firstRemote(picker: Locator): Promise<string> {
  const values = await picker
    .locator('option')
    .evaluateAll((options) => options.map((o) => (o as HTMLOptionElement).value))
  const remote = values.find((v) => v.startsWith('remote-vision:'))
  if (!remote) throw new Error('The desktop has no remote model for this role.')
  return remote
}

async function chooseDecisionPlusReasoning(screen: Locator): Promise<void> {
  // 'remote' picks the desktop's remote models for both roles (fast on a machine without a
  // big GPU); otherwise the ids given.
  const remote = process.env.OFFGRID_REAL_TASK_MODELS === 'remote'
  if (remote) {
    await screen.getByLabel('Web Use model strategy').selectOption('decision_plus_reasoning')
  }
  const decider = remote
    ? await firstRemote(screen.getByLabel('Web Use decision model'))
    : process.env.OFFGRID_REAL_DECIDER
  const grounder = remote
    ? await firstRemote(screen.getByLabel('Grounding specialist model'))
    : process.env.OFFGRID_REAL_GROUNDER
  if (!decider || !grounder) {
    return
  }
  await screen.getByLabel('Grounding specialist model').selectOption(grounder)
  await screen.getByLabel('Web Use model strategy').selectOption('decision_plus_reasoning')
  await screen.getByLabel('Web Use decision model').selectOption(decider)
  // Read back from the desktop: the pickers show what its store now holds.
  await expect(screen.getByLabel('Web Use model strategy')).toHaveValue('decision_plus_reasoning')
  await expect(screen.getByLabel('Web Use decision model')).toHaveValue(decider)
  await expect(screen.getByLabel('Grounding specialist model')).toHaveValue(grounder)
}

// The vault: made in the desktop with one synthetic login for the synthetic sign-in page (added
// through the desktop's own UI).
const VAULT_SITE = process.env.OFFGRID_REAL_VAULT && PAGES ? `${PAGES}/login.html` : undefined

test('the vault made in the desktop lists here and fills a sign-in page from the panel', async () => {
  test.skip(!VAULT_SITE, 'needs a vault with the demo login in the desktop')
  const { page, panel: vault } = await pageWithPanel(context, VAULT_SITE ?? '')
  await vault.getByRole('button', { name: 'Vault', exact: true }).click()
  const site = vault.getByRole('region', { name: 'On this site' })
  await expect(site).toContainText('Demo login', { timeout: 30_000 })
  await site
    .getByRole('button', { name: /^Fill / })
    .first()
    .click()
  await expect(page.getByLabel('Username')).toHaveValue('demo@example.test')
  await expect(page.getByLabel('Password')).toHaveValue(
    process.env.OFFGRID_REAL_VAULT_PASSWORD ?? 'demo-pass-1'
  )
  await vault.close()
})

test('the key icon in the sign-in field fills from the real vault', async () => {
  test.skip(!VAULT_SITE, 'needs a vault with the demo login in the desktop')
  const page = await context.newPage()
  await page.goto(VAULT_SITE ?? '')
  const user = page.getByLabel('Username')
  await user.click()
  const box = await user.boundingBox()
  if (!box) {
    throw new Error('no field box')
  }
  // The list opens under the field; its first account row, as the stub test picks it.
  await expect
    .poll(
      async () => {
        await page.mouse.click(box.x + 60, box.y + box.height + 4 + 38 + 24)
        return user.inputValue()
      },
      { timeout: 30_000 }
    )
    .toBe('demo@example.test')
  await expect(page.getByLabel('Password')).toHaveValue(
    process.env.OFFGRID_REAL_VAULT_PASSWORD ?? 'demo-pass-1'
  )
})

test('Desktop generates a password, imports CSV and shows the Desktop export instruction', async () => {
  test.skip(!VAULT_SITE, 'needs a vault with the demo login in the desktop')
  const { panel: vault } = await pageWithPanel(context, VAULT_SITE ?? '')
  await vault.getByRole('button', { name: 'Vault', exact: true }).click()
  await expect(vault.getByRole('list', { name: 'Vault items' })).toBeVisible()
  await vault.getByRole('button', { name: 'Vault tools' }).click()
  await vault.getByRole('menuitem', { name: 'Password generator' }).click()
  const password = vault.getByLabel('Generated password')
  await expect(password).toHaveText(/.{20}/)
  const first = await password.textContent()
  await vault.getByRole('button', { name: 'Regenerate', exact: true }).click()
  await expect(password).not.toHaveText(first ?? '')
  await expect(password).toHaveText(/.{20}/)
  await expect(vault.getByLabel(/^Strength:/)).toBeVisible()
  await vault.getByRole('button', { name: 'Back' }).click()
  await vault.getByRole('button', { name: 'Vault tools' }).click()
  await vault.getByRole('menuitem', { name: 'Import and export' }).click()
  await vault.getByLabel('LastPass CSV').setInputFiles({
    name: 'synthetic-bridge-vault.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'url,username,password,totp,extra,name,grouping,fav\nhttps://imported.example.test,browser-import,SyntheticImported42,,,Browser import,,0\nhttps://folder.example.test,synthetic-folder,SyntheticFolder42,,,Folder import,Work,0'
    )
  })
  await expect(vault.getByRole('status')).toHaveText('Imported 2 items.')
  await expect(
    vault.getByText('Export your vault from Off Grid AI Desktop. It saves an encrypted KDBX file.')
  ).toBeVisible()
  await expect(vault.getByRole('button', { name: /Export/ })).toHaveCount(0)
  await vault.getByRole('button', { name: 'Back' }).click()
  await expect(vault.getByRole('list', { name: 'Vault items' })).toContainText('Browser import')
  await expect(vault.getByRole('list', { name: 'Vault items' })).toContainText('Folder import')
  await vault.close()
})
