#!/usr/bin/env node
// Write the update feed that installed Firefox betas read.
//
// Usage: node .github/beta/firefox-feed.mjs <signed.xpi> <version> <download URL> <out.json>

import console from 'node:console'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import process from 'node:process'
import { firefoxFeed } from './beta.shared.mjs'

const [xpi, version, link, out] = process.argv.slice(2)
if (!out) {
  console.error('usage: node .github/beta/firefox-feed.mjs <signed.xpi> <version> <url> <out.json>')
  process.exit(1)
}
const sha256 = createHash('sha256').update(readFileSync(xpi)).digest('hex')
writeFileSync(out, `${JSON.stringify(firefoxFeed({ version, link, sha256 }), null, 2)}\n`)
