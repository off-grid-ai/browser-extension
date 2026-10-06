import { test, expect, type BrowserContext } from '@playwright/test'
import type { StubGateway } from './fixtures/gateway'
import { FREE } from './fixtures/desktop-bridge'
import { launch, pageWithPanel } from './fixtures/extension'

// The private extension <-> desktop link: real keys, real sealed calls, the real bridge
// service. Only the desktop's data (demo) and its confirm click are stand-ins.

const LOGIN = 'http://127.0.0.1:7878/pages/login.html'

test.describe('private desktop link', () => {
  let context: BrowserContext
  let gateway: StubGateway | null

  test.afterEach(async () => {
    await context?.close()
    await gateway?.close()
  })

  test('shows the same six words the desktop confirms, then pairs', async () => {
    ;({ context, gateway } = await launch('ok'))
    const { panel } = await pageWithPanel(context, LOGIN)
    await panel.getByRole('button', { name: 'Settings' }).click()
    await panel.getByRole('tab', { name: 'Desktop' }).click()
    await panel.getByRole('button', { name: 'Pair with desktop' }).click()

    await expect(panel.getByText('Waiting for the desktop')).toBeVisible()
    await expect.poll(() => gateway?.desktop.codes.length).toBe(1)
    const words = gateway?.desktop.codes[0]?.split('-').join(' ') ?? ''
    await expect(panel.getByText(words, { exact: true })).toBeVisible()
    await panel.screenshot({ path: 'e2e/screenshots/desktop-pairing-code.png' })

    await expect(panel.getByText('Paired', { exact: true })).toBeVisible()
    await expect(panel.getByText('Vault')).toBeVisible()
    await panel.screenshot({ path: 'e2e/screenshots/desktop-paired-pro.png' })

    // Nothing readable on loopback after pairing: every call is sealed.
    await panel.getByRole('button', { name: 'Back' }).click()
    await panel.getByRole('button', { name: 'Vault', exact: true }).click()
    await expect(panel.getByRole('list', { name: 'Vault items' })).toContainText('(demo)')
    const rpc = gateway?.desktop.wire.filter((w) => w.includes('"d":')) ?? []
    expect(rpc.length).toBeGreaterThan(0)
    for (const body of rpc) {
      expect(Object.keys(JSON.parse(body) as object).sort()).toEqual(['c', 'd', 'n', 'v'])
      expect(body).not.toMatch(/vault|status|list|demo/i)
    }
  })

  test('a declined pairing says so and can be retried', async () => {
    ;({ context, gateway } = await launch('ok'))
    if (gateway) {
      gateway.desktop.approve = false
    }
    const { panel } = await pageWithPanel(context, LOGIN)
    await panel.getByRole('button', { name: 'Settings' }).click()
    await panel.getByRole('tab', { name: 'Desktop' }).click()
    await panel.getByRole('button', { name: 'Pair with desktop' }).click()
    await expect(panel.getByText('Pairing was declined in the desktop.')).toBeVisible()
    await expect(panel.getByRole('button', { name: 'Pair with desktop' })).toBeVisible()
  })

  test('Free desktop: chats and connectors work, the vault says Pro', async () => {
    ;({ context, gateway } = await launch('ok'))
    if (gateway) {
      gateway.desktop.features = FREE
    }
    const { panel } = await pageWithPanel(context, LOGIN)
    await panel.getByRole('button', { name: 'Settings' }).click()
    await panel.getByRole('tab', { name: 'Desktop' }).click()
    await panel.getByRole('button', { name: 'Pair with desktop' }).click()
    await expect(panel.getByText('Paired', { exact: true })).toBeVisible()
    await expect(panel.getByText('Off Grid AI Pro').first()).toBeVisible()
    await panel.screenshot({ path: 'e2e/screenshots/desktop-paired-free.png' })

    await panel.getByRole('button', { name: 'Back' }).click()
    await panel.getByRole('button', { name: 'Vault', exact: true }).click()
    await expect(panel.getByText(/The vault is part of Off Grid AI Pro/)).toBeVisible()
    await panel.screenshot({ path: 'e2e/screenshots/vault-pro-required.png' })
  })

  test("the desktop's accounts show in Connectors, and removing one asks first", async () => {
    ;({ context, gateway } = await launch('ok'))
    const { panel } = await pageWithPanel(context, LOGIN)
    await panel.getByRole('button', { name: 'Settings' }).click()
    await panel.getByRole('tab', { name: 'Desktop' }).click()
    await panel.getByRole('button', { name: 'Pair with desktop' }).click()
    await expect(panel.getByText('Paired', { exact: true })).toBeVisible()
    await panel.getByRole('tab', { name: 'Connectors' }).click()

    const google = panel.getByRole('group', { name: 'Google (demo@example.com)' })
    await expect(google).toContainText('Reads Gmail, Calendar')
    await expect(google).toContainText('Not granted: Drive')
    await expect(panel.getByRole('group', { name: 'Microsoft (demo@example.org)' })).toContainText(
      'Sign in again in Off Grid AI Desktop'
    )
    await expect(panel.getByText('1 account needs a new sign-in.')).toBeVisible()
    await expect(panel.getByRole('group', { name: 'Obsidian (Demo vault)' })).toBeVisible()
    // Accounts are added on the desktop; the browser only adds plain web connectors.
    await expect(panel.getByText(/Add Google, Microsoft and Obsidian accounts/)).toBeVisible()
    await panel.screenshot({ path: 'e2e/screenshots/settings-accounts.png' })

    await google.getByRole('button', { name: 'Remove Google (demo@example.com)' }).click()
    const confirm = panel.getByRole('alertdialog', { name: 'Remove Google (demo@example.com)?' })
    await confirm.getByRole('button', { name: 'Keep' }).click()
    await expect(google).toBeVisible()
    await google.getByRole('button', { name: 'Remove Google (demo@example.com)' }).click()
    await confirm.getByRole('button', { name: 'Remove' }).click()
    await expect(google).toHaveCount(0)
  })
})
