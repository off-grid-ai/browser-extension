import { execSync } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { test, expect, type BrowserContext, type Locator, type Page } from '@playwright/test'
import { launch, openPanel, pageWithPanel, send } from './fixtures/extension'

// Against a REAL Off Grid AI Desktop on 127.0.0.1:7878, not the stub: the real gateway, the
// real bridge and settings store, a real model. Opt-in and never in CI:
//
//   OFFGRID_REAL_DESKTOP=1                 run these at all
//   OFFGRID_APPROVE_PAIR='<command>'        clicks Pair in the desktop's own dialog (e.g. an
//                                          xdotool script for a virtual display)
//   OFFGRID_REAL_PAGES=http://127.0.0.1:N   e2e/fixtures/pages served on another loopback port
//                                          (the desktop holds 7878): synthetic pages only
//   OFFGRID_REAL_VAULT=1                    the desktop's vault holds the demo login for them
//   OFFGRID_REAL_DECIDER=<id>               run the web task as Decision + Reasoning: this
//   OFFGRID_REAL_GROUNDER=<id>              Decision model and Grounding specialist, both set
//                                          from the panel's Tasks pickers
//   OFFGRID_REAL_TASK_MODELS=remote         or use the desktop's remote models for both
//   OFFGRID_REAL_PROFILE=<dir>              the kept test profile (default ~/.offgrid-e2e/real-
//                                          desktop-chrome): pair once, later runs reuse it
//
// Uses only the desktop's own state (its model, its settings); nothing synthetic is sent
// beyond the prompts below, and nothing here is captured into e2e/screenshots.

test.describe.configure({ mode: 'serial' })
// A hang names the step instead of waiting out a whole test's timeout.
test.use({ actionTimeout: 30_000 })
test.skip(!process.env.OFFGRID_REAL_DESKTOP, 'needs a real Off Grid AI Desktop')

const PAGES = process.env.OFFGRID_REAL_PAGES ?? ''
const PROFILE =
  process.env.OFFGRID_REAL_PROFILE ?? join(homedir(), '.offgrid-e2e', 'real-desktop-chrome')

let context: BrowserContext
let panel: Page

test.beforeAll(async () => {
  // A profile kept between runs, so the desktop's pairing is approved once, not every run. A test
  // profile of its own, never the user's Chrome: none of their browsing comes into the run.
  ;({ context } = await launch(null, { grantAllSites: true, profileDir: PROFILE }))
  panel = await openPanel(context)
})

test.afterAll(async () => {
  await context?.close()
})

test('pairs with the real desktop through its own confirm dialog', async () => {
  test.setTimeout(150_000)
  await panel.getByRole('button', { name: 'Settings' }).click()
  await panel.getByRole('tab', { name: 'Desktop' }).click()
  // Paired on an earlier run with this profile: nothing to approve.
  const paired = panel.getByText('Paired', { exact: true })
  const pair = panel.getByRole('button', { name: 'Pair with desktop' })
  await expect(paired.or(pair)).toBeVisible({ timeout: 30_000 })
  if (await paired.isVisible()) {
    await panel.getByRole('button', { name: 'Back' }).click()
    return
  }
  await pair.click()
  await expect(panel.getByText('Waiting for the desktop')).toBeVisible()
  const approve = process.env.OFFGRID_APPROVE_PAIR
  if (approve) {
    execSync(approve, { stdio: 'inherit', timeout: 60_000 })
  }
  await expect(panel.getByText('Paired', { exact: true })).toBeVisible({ timeout: 120_000 })
  await panel.getByRole('button', { name: 'Back' }).click()
})

const desktopJson = async (path: string): Promise<Record<string, unknown>> =>
  (await (await fetch(`http://127.0.0.1:7878${path}`)).json()) as Record<string, unknown>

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
  // A picker when a Computer Use model is installed, otherwise the way to get one.
  await expect(
    screen
      .getByLabel('Grounding specialist model')
      .or(screen.getByText('Install a Computer Use model in Models first'))
  ).toBeVisible()
  // Tools: the desktop's tool list.
  await screen.getByRole('tab', { name: 'Tools' }).click()
  await expect(screen.getByRole('switch').first()).toBeVisible()
  await panel.getByRole('button', { name: 'Back' }).click()
})

test('Models shows what the desktop has installed, with its active model', async () => {
  const installed = (await desktopJson('/v1/models/installed')).installed as string[]
  expect(installed.length).toBeGreaterThan(0)
  await panel.getByRole('button', { name: 'Chat history' }).click()
  await panel.getByRole('button', { name: 'Models', exact: true }).click()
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
    fetch('http://127.0.0.1:7878/v1/settings', {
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

test('chats with the real model, inside the thinking budget set in the panel', async () => {
  // The whole path: the budget is chosen in the panel, saved on the desktop, read back by the
  // worker and sent with the chat; the engine stops thinking at it and answers. Without a
  // budget a small model on a slow machine can think until the context fills.
  test.setTimeout(240_000)
  const original = (await desktopJson('/v1/settings')).reasoningBudget
  try {
    await panel.getByRole('button', { name: 'Settings' }).click()
    const screen = panel.getByRole('region', { name: 'Settings' })
    await screen.getByRole('tab', { name: 'Text' }).click()
    await screen.getByLabel('Thinking budget').selectOption('512')
    await expect.poll(async () => (await desktopJson('/v1/settings')).reasoningBudget).toBe(512)
    await panel.getByRole('button', { name: 'Back' }).click()

    await send(panel, 'Reply with exactly these three words: hello from OGAD')
    await expect(panel.getByLabel('Off Grid', { exact: true }).last()).toContainText(
      /hello from OGAD/i,
      {
        timeout: 200_000
      }
    )
  } finally {
    // Leave the desktop as it was.
    await fetch('http://127.0.0.1:7878/v1/settings', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ reasoningBudget: original })
    })
  }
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
// through the desktop's own vault IPC).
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
  await expect(page.getByLabel('Password')).toHaveValue('demo-pass-1')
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
  await expect(page.getByLabel('Password')).toHaveValue('demo-pass-1')
})
