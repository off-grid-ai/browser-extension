#!/usr/bin/env node
// Refuse to sign anything but the beta add-on. Usage: check-firefox-beta.mjs <unzipped dir>

import console from 'node:console'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import process from 'node:process'
import { notBetaReason } from './beta.shared.mjs'

const manifest = JSON.parse(readFileSync(resolve(process.argv[2], 'manifest.json'), 'utf8'))
const reason = notBetaReason(manifest, 'firefox')
if (reason) {
  console.error(`::error title=Firefox beta::Refusing to sign: ${reason}`)
  process.exit(1)
}
