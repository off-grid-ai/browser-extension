#!/usr/bin/env node
// Zip the built extension for the stores: dist/packages/offgrid-ai-<version>-<target>.zip.
//
// Usage: node scripts/package.mjs [chrome|firefox ...]   (default: both)
// Run after a build. `npm run package` cleans, builds both targets, then calls this.
// With RELEASE_TAG set (the release workflow sets it), the tag must match package.json.

import { readFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { packageTarget, RELEASE_TARGETS, tagVersionMismatch } from './release.shared.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const { version } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
const targets = process.argv.slice(2).length > 0 ? process.argv.slice(2) : RELEASE_TARGETS

const unknown = targets.filter((target) => !RELEASE_TARGETS.includes(target))
if (unknown.length > 0) {
  console.error(`[package] unknown target: ${unknown.join(', ')}`)
  process.exit(1)
}

const mismatch = tagVersionMismatch(process.env.RELEASE_TAG, version)
if (mismatch) {
  console.error(`[package] ${mismatch}`)
  process.exit(1)
}

const distDir = resolve(root, 'dist')
const outDir = resolve(distDir, 'packages')
try {
  for (const target of targets) {
    const { zipPath, sha256 } = packageTarget({ distDir, outDir, target, version })
    console.warn(`[package] ${relative(root, zipPath)}  sha256 ${sha256}`)
  }
} catch (error) {
  console.error(`[package] ${error.message}`)
  process.exit(1)
}
