import { defineConfig } from '@playwright/test'

// E2E against the BUILT extension in a real Chromium. Never against a real desktop app —
// the suite stands up a stub gateway (e2e/fixtures/gateway.ts) so the failure paths
// (gateway down, no model, mid-stream disconnect, malformed SSE) are testable, not just
// the happy path. See CLAUDE.md "E2E — synthetic data only".
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false, // one browser context owns the loaded extension
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  use: {
    trace: 'on-first-retry',
    screenshot: 'only-on-failure'
  }
})
