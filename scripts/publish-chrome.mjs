#!/usr/bin/env node
// Upload the packaged Chrome build to the Chrome Web Store and submit it for review.
//
// Usage: node scripts/publish-chrome.mjs [--mode upload|publish|staged] [--zip <path>]
//                                        [--skip-if-pending]
//   upload   - upload as a draft only; submit from the dashboard
//   publish  - upload and submit for review; goes live when approved (default)
//   staged   - upload and submit; hold the approved version until published by hand
//
// Settings come from the environment (CI secrets) or, locally, from .env.local:
//   CWS_PUBLISHER_ID, CWS_EXTENSION_ID, CWS_CLIENT_ID, CWS_CLIENT_SECRET, CWS_REFRESH_TOKEN
// See docs/RELEASE.md for how to create them.

import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'
import { createChromeStoreClient, releaseToChromeStore } from './chrome-store.mjs'
import { packageFileName, readStoreSettings } from './release.shared.mjs'

const MODES = ['upload', 'publish', 'staged']
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const { version } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))

const { values } = parseArgs({
  options: {
    mode: { type: 'string', default: 'publish' },
    'skip-if-pending': { type: 'boolean', default: false },
    zip: { type: 'string', default: `dist/packages/${packageFileName('chrome', version)}` }
  }
})

function fail(message) {
  console.error(`[publish-chrome] ${message}`)
  process.exit(1)
}

if (!MODES.includes(values.mode)) {
  fail(`--mode must be one of ${MODES.join(', ')}`)
}

const envFile = resolve(root, '.env.local')
if (existsSync(envFile)) {
  process.loadEnvFile(envFile)
}

const zipPath = resolve(root, values.zip)
if (!existsSync(zipPath)) {
  fail(`No package at ${values.zip}. Run npm run package:chrome first.`)
}

try {
  const client = createChromeStoreClient({ settings: readStoreSettings(process.env) })
  const zip = readFileSync(zipPath)
  console.warn(`[publish-chrome] uploading ${values.zip} (mode: ${values.mode})`)
  const result = await releaseToChromeStore(client, {
    zip,
    mode: values.mode,
    skipIfPending: values['skip-if-pending']
  })
  if (result.skipped) {
    console.warn(
      `[publish-chrome] skipped: ${result.skipped.version} is ${result.skipped.state}. ` +
        'The next release submits once that review ends.'
    )
    process.exit(0)
  }
  console.warn(`[publish-chrome] uploaded version ${result.uploaded ?? version}`)
  if (result.state) {
    console.warn(`[publish-chrome] submission state: ${result.state}`)
  }
  for (const warning of result.warnings) {
    console.warn(`[publish-chrome] store warning: ${warning}`)
  }
} catch (error) {
  fail(error.message)
}
