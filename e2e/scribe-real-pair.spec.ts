import { test, expect } from '@playwright/test'
import { launch, openPanel } from './fixtures/extension'

// Pairs a browser profile with a real Off Grid AI Desktop on 7878, for the opt-in real-desktop
// Scribe specs. A person confirms the matching challenge in the Desktop's own dialog. Opt-in:
//
//   OFFGRID_REAL_PAIR=1                     run this at all
//   OFFGRID_REAL_PROFILE=<dir>              the profile to pair, kept for the other real specs
//
// A profile that is already paired fails here: there is nothing to pair.

test.skip(!process.env.OFFGRID_REAL_PAIR, 'pairs with a real Off Grid AI Desktop')

test('pairs with the real desktop through its own confirm dialog', async () => {
  test.setTimeout(180_000)
  const { context } = await launch(null, {
    grantAllSites: true,
    profileDir: process.env.OFFGRID_REAL_PROFILE ?? ''
  })
  try {
    const panel = await openPanel(context)
    const pair = panel.getByRole('button', { name: 'Pair with desktop' })
    await expect(pair).toBeVisible({ timeout: 30_000 })
    await pair.click()
    // Confirm the matching challenge in the Desktop UI.
    await expect(panel.getByRole('textbox', { name: 'Message' })).toBeVisible({ timeout: 150_000 })
  } finally {
    await context.close()
  }
})
