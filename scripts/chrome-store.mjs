// Chrome Web Store API v2 client: upload a package, wait for processing, submit it.
// https://developer.chrome.com/docs/webstore/using-api
//
// The base URLs and fetch are parameters so the integration test can run the real client
// against a local stub server. Never log the tokens or the settings.

export const CHROME_STORE_API = 'https://chromewebstore.googleapis.com'
export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
export const GOOGLE_CONSENT_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
export const CHROME_STORE_SCOPE = 'https://www.googleapis.com/auth/chromewebstore'

// The consent page the store account owner approves once. offline + consent makes Google
// return a refresh token every time, also when the account approved this client before.
export function consentUrl({ clientId, redirectUri, state }) {
  const url = new URL(GOOGLE_CONSENT_URL)
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: CHROME_STORE_SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    state
  }).toString()
  return url.toString()
}

// Trade the one-time code from the consent redirect for the long-lived refresh token.
export async function exchangeCode({ settings, code, redirectUri }, transport = {}) {
  const { tokenUrl = GOOGLE_TOKEN_URL, fetchImpl = fetch } = transport
  const response = await fetchImpl(tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: settings.clientId,
      client_secret: settings.clientSecret,
      code,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code'
    })
  })
  const body = await readJson(response, 'Code exchange')
  if (!body.refresh_token) {
    throw new Error('Code exchange failed: the response had no refresh_token')
  }
  return body.refresh_token
}

async function readJson(response, step) {
  const text = await response.text()
  let body = {}
  try {
    body = text ? JSON.parse(text) : {}
  } catch {
    body = { raw: text.slice(0, 200) }
  }
  if (!response.ok) {
    const detail = body.error?.message ?? body.error_description ?? body.error ?? body.raw ?? ''
    throw new Error(`${step} failed: HTTP ${response.status} ${detail}`.trim())
  }
  return body
}

export function createChromeStoreClient({
  settings,
  apiBase = CHROME_STORE_API,
  tokenUrl = GOOGLE_TOKEN_URL,
  fetchImpl = fetch
}) {
  const item = `publishers/${settings.publisherId}/items/${settings.extensionId}`
  const auth = (token) => ({ Authorization: `Bearer ${token}` })

  return {
    async getAccessToken() {
      const response = await fetchImpl(tokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: settings.clientId,
          client_secret: settings.clientSecret,
          refresh_token: settings.refreshToken,
          grant_type: 'refresh_token'
        })
      })
      const body = await readJson(response, 'Access token')
      if (!body.access_token) {
        throw new Error('Access token failed: the response had no access_token')
      }
      return body.access_token
    },

    async upload(token, zip) {
      const response = await fetchImpl(`${apiBase}/upload/v2/${item}:upload`, {
        method: 'POST',
        headers: { ...auth(token), 'Content-Type': 'application/zip' },
        body: zip
      })
      return readJson(response, 'Upload')
    },

    async fetchStatus(token) {
      const response = await fetchImpl(`${apiBase}/v2/${item}:fetchStatus`, {
        headers: auth(token)
      })
      return readJson(response, 'Status')
    },

    async publish(token, { staged }) {
      const response = await fetchImpl(`${apiBase}/v2/${item}:publish`, {
        method: 'POST',
        headers: { ...auth(token), 'Content-Type': 'application/json' },
        body: JSON.stringify({ publishType: staged ? 'STAGED_PUBLISH' : 'DEFAULT_PUBLISH' })
      })
      return readJson(response, 'Publish')
    }
  }
}

// The store takes one submission at a time. While one waits for review (or waits, approved,
// to be published by hand), a new submission is skipped, not forced: cancelling the
// pending one would send the item to the back of the review queue.
const BLOCKING_STATES = ['PENDING_REVIEW', 'STAGED']

export function pendingSubmission(status) {
  const submitted = status?.submittedItemRevisionStatus
  if (!submitted || !BLOCKING_STATES.includes(submitted.state)) {
    return null
  }
  const version = submitted.distributionChannels?.[0]?.crxVersion ?? 'unknown'
  return { state: submitted.state, version }
}

const wait = (ms) => new Promise((done) => setTimeout(done, ms))

// The store processes some uploads asynchronously. Poll fetchStatus until it settles.
async function settleUpload(client, token, { first, attempts, delayMs }) {
  let state = first.uploadState
  for (let attempt = 0; state === 'IN_PROGRESS' && attempt < attempts; attempt += 1) {
    await wait(delayMs)
    state = (await client.fetchStatus(token)).lastAsyncUploadState
  }
  if (state !== 'SUCCEEDED') {
    throw new Error(`Upload did not succeed: state ${state ?? 'unknown'}`)
  }
}

// mode: 'upload' (draft only), 'publish' (submit for review) or 'staged' (submit, and hold
// the approved version until someone publishes it from the dashboard).
// With skipIfPending, a submission already in review makes this return { skipped } and
// upload nothing.
export async function releaseToChromeStore(client, { zip, mode, poll = {}, skipIfPending }) {
  const token = await client.getAccessToken()
  if (skipIfPending && mode !== 'upload') {
    const pending = pendingSubmission(await client.fetchStatus(token))
    if (pending) {
      return { skipped: pending, uploaded: null, state: null, warnings: [] }
    }
  }
  const first = await client.upload(token, zip)
  await settleUpload(client, token, {
    first,
    attempts: poll.attempts ?? 30,
    delayMs: poll.delayMs ?? 10_000
  })
  const result = { skipped: null, uploaded: first.crxVersion ?? null, state: null, warnings: [] }
  if (mode === 'upload') {
    return result
  }
  const published = await client.publish(token, { staged: mode === 'staged' })
  result.state = published.state ?? null
  result.warnings = (published.warningInfo?.warnings ?? []).map((w) => w.description ?? w.reason)
  return result
}
