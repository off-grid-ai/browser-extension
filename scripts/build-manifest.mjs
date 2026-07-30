#!/usr/bin/env node
// Emit dist/<target>/manifest.json from the shared source of truth.
//
// Usage: node scripts/build-manifest.mjs <chrome|firefox>

import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { buildManifest } from './manifest.shared.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const target = process.argv[2]

if (!target) {
  console.error('usage: node scripts/build-manifest.mjs <chrome|firefox>')
  process.exit(1)
}

const outDir = resolve(here, '..', 'dist', target)
mkdirSync(outDir, { recursive: true })

const manifest = buildManifest(target)
writeFileSync(resolve(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)

console.warn(`[build-manifest] wrote dist/${target}/manifest.json`)
