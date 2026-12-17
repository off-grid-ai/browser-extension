#!/usr/bin/env node
// Upload the beta ZIP to the separate beta item in the Chrome Web Store and submit it.
// Skips, with exit 0, when no beta item is set. Refuses the public item and a non-beta ZIP.
//
// Usage: node .github/beta/publish-chrome-beta.mjs <zip>
// Env: CWS_BETA_EXTENSION_ID, plus the CWS_* settings the stable release uses.

import { execFileSync } from 'node:child_process'
import console from 'node:console'
import { readFileSync } from 'node:fs'
import process from 'node:process'
import { createChromeStoreClient, releaseToChromeStore } from '../../scripts/chrome-store.mjs'
import { readStoreSettings } from '../../scripts/release.shared.mjs'
import { chromeBetaTarget, notBetaReason } from './beta.shared.mjs'

const zipPath = process.argv[2]

try {
  const target = chromeBetaTarget(process.env)
  if (target.skip) {
    console.log(
      `::notice title=Chrome beta skipped::${target.skip}. See docs/RELEASE.md "Beta setup".`
    )
    process.exit(0)
  }
  const manifest = JSON.parse(
    execFileSync('unzip', ['-p', zipPath, 'manifest.json'], { encoding: 'utf8' })
  )
  const reason = notBetaReason(manifest, 'chrome')
  if (reason) {
    throw new Error(`Refusing to upload: ${reason}`)
  }
  const client = createChromeStoreClient({ settings: readStoreSettings(target.env) })
  const result = await releaseToChromeStore(client, {
    zip: readFileSync(zipPath),
    mode: 'publish',
    skipIfPending: true
  })
  if (result.skipped) {
    const { version, state } = result.skipped
    console.log(
      `::notice title=Chrome beta skipped::Beta ${version} is ${state}. Run the beta again when that review ends.`
    )
    process.exit(0)
  }
  console.warn(`[chrome-beta] submitted ${manifest.version_name}: ${result.state ?? 'unknown'}`)
  for (const warning of result.warnings) {
    console.warn(`[chrome-beta] store warning: ${warning}`)
  }
} catch (error) {
  console.error(`::error title=Chrome beta::${error.message}`)
  process.exit(1)
}
