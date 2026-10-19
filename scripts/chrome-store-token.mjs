#!/usr/bin/env node
// Get CWS_REFRESH_TOKEN once, without pasting the client secret into any web page.
//
// Usage: npm run release:chrome-token
//
// Needs CWS_CLIENT_ID and CWS_CLIENT_SECRET in .env.local, and the OAuth client must list
// http://127.0.0.1:53219/callback as an authorized redirect URI. The script prints a Google
// consent link; open it as the account that owns the store item and click Allow. The code
// comes back to this script on loopback, it trades the code for a refresh token, and writes
// the token into .env.local. Nothing secret is printed.

import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { consentUrl, exchangeCode } from './chrome-store.mjs'
import { setEnvValue } from './release.shared.mjs'

const PORT = 53219
const REDIRECT_URI = `http://127.0.0.1:${PORT}/callback`
const TIMEOUT_MS = 5 * 60_000

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const envFile = resolve(root, '.env.local')

function fail(message) {
  console.error(`[chrome-token] ${message}`)
  process.exit(1)
}

if (existsSync(envFile)) {
  process.loadEnvFile(envFile)
}
const clientId = process.env.CWS_CLIENT_ID?.trim()
const clientSecret = process.env.CWS_CLIENT_SECRET?.trim()
if (!clientId || !clientSecret) {
  fail('Set CWS_CLIENT_ID and CWS_CLIENT_SECRET in .env.local first.')
}

const state = randomBytes(16).toString('hex')

function reply(res, status, text) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' })
  res.end(text)
}

async function handleCallback(url, res) {
  if (url.searchParams.get('state') !== state) {
    reply(res, 400, 'State does not match. Start again.')
    return false
  }
  const code = url.searchParams.get('code')
  if (!code) {
    reply(res, 400, `Google returned: ${url.searchParams.get('error') ?? 'no code'}`)
    fail(`Consent was not given: ${url.searchParams.get('error') ?? 'no code'}`)
  }
  const refreshToken = await exchangeCode({
    settings: { clientId, clientSecret },
    code,
    redirectUri: REDIRECT_URI
  })
  const text = existsSync(envFile) ? readFileSync(envFile, 'utf8') : ''
  writeFileSync(envFile, setEnvValue(text, 'CWS_REFRESH_TOKEN', refreshToken))
  reply(res, 200, 'Done. The refresh token is saved in .env.local. You can close this tab.')
  return true
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', REDIRECT_URI)
  if (url.pathname !== '/callback') {
    reply(res, 404, 'Not found')
    return
  }
  handleCallback(url, res)
    .then((done) => {
      if (done) {
        console.warn('[chrome-token] saved CWS_REFRESH_TOKEN in .env.local')
        server.close()
        process.exit(0)
      }
    })
    .catch((error) => {
      reply(res, 500, 'Token exchange failed. See the terminal.')
      fail(error.message)
    })
})

server.on('error', (error) => fail(`Cannot listen on 127.0.0.1:${PORT}: ${error.message}`))
server.listen(PORT, '127.0.0.1', () => {
  console.warn('[chrome-token] open this link as the store account owner and click Allow:')
  console.warn(consentUrl({ clientId, redirectUri: REDIRECT_URI, state }))
})
setTimeout(() => fail('No consent within 5 minutes. Run it again.'), TIMEOUT_MS).unref()
