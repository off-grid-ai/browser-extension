#!/usr/bin/env node
// Upload the packaged Chrome build to Microsoft Edge Add-ons and submit it for certification.
// Edge runs the Chrome build as it is.
//
// Usage: node scripts/publish-edge.mjs [--mode upload|publish] [--zip <path>] [--notes <text>]
//   upload   - replace the draft only; submit from Partner Center
//   publish  - replace the draft and submit it; goes live when certified (default)
//
// Settings come from the environment (CI secrets) or, locally, from .env.local:
//   EDGE_PRODUCT_ID, EDGE_CLIENT_ID, EDGE_API_KEY
// See docs/RELEASE.md "Edge Add-ons from CI".

import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'
import { createEdgeStoreClient, readEdgeStoreSettings, releaseToEdgeStore } from './edge-store.mjs'
import { packageFileName } from './release.shared.mjs'

const MODES = ['upload', 'publish']
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const { version } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))

const { values } = parseArgs({
  options: {
    mode: { type: 'string', default: 'publish' },
    notes: { type: 'string', default: '' },
    zip: { type: 'string', default: `dist/packages/${packageFileName('chrome', version)}` }
  }
})

function fail(message) {
  console.error(`[publish-edge] ${message}`)
  process.exit(1)
}

if (!MODES.includes(values.mode)) fail(`--mode must be one of ${MODES.join(', ')}`)

const envFile = resolve(root, '.env.local')
if (existsSync(envFile)) process.loadEnvFile(envFile)

const zipPath = resolve(root, values.zip)
if (!existsSync(zipPath)) fail(`No package at ${values.zip}. Run npm run package:chrome first.`)

try {
  const client = createEdgeStoreClient({ settings: readEdgeStoreSettings(process.env) })
  console.warn(`[publish-edge] uploading ${values.zip} (mode: ${values.mode})`)
  const result = await releaseToEdgeStore(client, {
    zip: readFileSync(zipPath),
    mode: values.mode,
    notes: values.notes || `Version ${version}`
  })
  if (result.skipped) {
    console.warn(`[publish-edge] draft updated; not submitted: ${result.skipped}`)
  } else {
    console.warn(`[publish-edge] ${result.submitted ? 'submitted' : 'uploaded'} version ${version}`)
  }
} catch (error) {
  fail(error.message)
}
