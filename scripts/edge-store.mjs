// Microsoft Edge Add-ons API v1.1 client: upload a package as the draft, wait for it to be
// processed, then submit the draft for certification.
// https://learn.microsoft.com/microsoft-edge/extensions/publish/api/using-addons-api
//
// The product must already exist in Partner Center (the first submission is made there by hand);
// after that, every update goes through here. The base URL and fetch are parameters so the
// integration test runs the real client against a local stub. Never log the key or the settings.

export const EDGE_STORE_API = 'https://api.addons.microsoftedge.microsoft.com'
export const EDGE_STORE_SETTINGS = ['EDGE_PRODUCT_ID', 'EDGE_CLIENT_ID', 'EDGE_API_KEY']

export function missingEdgeStoreSettings(env) {
  return EDGE_STORE_SETTINGS.filter((key) => !env[key]?.trim())
}

export function readEdgeStoreSettings(env) {
  const missing = missingEdgeStoreSettings(env)
  if (missing.length > 0) {
    throw new Error(`Missing Edge Add-ons settings: ${missing.join(', ')}`)
  }
  return {
    productId: env.EDGE_PRODUCT_ID.trim(),
    clientId: env.EDGE_CLIENT_ID.trim(),
    apiKey: env.EDGE_API_KEY.trim()
  }
}

async function readBody(response) {
  const text = await response.text()
  try {
    return text ? JSON.parse(text) : {}
  } catch {
    return { message: text.slice(0, 200) }
  }
}

/** The operation id an accepted request names in its Location header. */
async function operationOf(response, step) {
  if (response.status !== 202) {
    const body = await readBody(response)
    throw new Error(`${step} failed: HTTP ${response.status} ${body.message ?? ''}`.trim())
  }
  const location = response.headers.get('location') ?? ''
  const id = location.split('/').filter(Boolean).pop()
  if (!id) throw new Error(`${step} failed: the response named no operation`)
  return id
}

export function createEdgeStoreClient({ settings, apiBase = EDGE_STORE_API, fetchImpl = fetch }) {
  const product = `${apiBase}/v1/products/${encodeURIComponent(settings.productId)}`
  const headers = { Authorization: `ApiKey ${settings.apiKey}`, 'X-ClientID': settings.clientId }

  async function status(url, step) {
    const response = await fetchImpl(url, { headers })
    const body = await readBody(response)
    if (!response.ok) {
      throw new Error(`${step} failed: HTTP ${response.status} ${body.message ?? ''}`.trim())
    }
    return body
  }

  return {
    async upload(zip) {
      const response = await fetchImpl(`${product}/submissions/draft/package`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/zip' },
        body: zip
      })
      return operationOf(response, 'Upload')
    },
    uploadStatus(operationId) {
      return status(
        `${product}/submissions/draft/package/operations/${operationId}`,
        'Upload status'
      )
    },
    async submit(notes) {
      const response = await fetchImpl(`${product}/submissions`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ notes })
      })
      return operationOf(response, 'Submit')
    },
    submitStatus(operationId) {
      return status(`${product}/submissions/operations/${operationId}`, 'Submit status')
    }
  }
}

const wait = (ms) => new Promise((done) => setTimeout(done, ms))

/** What a failed operation said, in one line. */
function failure(body) {
  const errors = (body.errors ?? []).map((e) => e.message).filter(Boolean)
  return [body.message, ...errors].filter(Boolean).join(' ') || `status ${body.status ?? 'unknown'}`
}

/** A submission refused because another one is still being certified: wait for that one. */
export function blockedByPendingSubmission(body) {
  return (
    body?.errorCode === 'InProgressSubmission' || /in progress|in review/i.test(body?.message ?? '')
  )
}

async function settle(read, { attempts, delayMs }) {
  let body = await read()
  for (let attempt = 0; body.status === 'InProgress' && attempt < attempts; attempt += 1) {
    await wait(delayMs)
    body = await read()
  }
  return body
}

// mode: 'upload' (the draft only; submit from Partner Center) or 'publish' (submit it for
// certification; it goes live when Microsoft approves it).
export async function releaseToEdgeStore(client, { zip, mode, notes = '', poll = {} }) {
  const timing = { attempts: poll.attempts ?? 30, delayMs: poll.delayMs ?? 10_000 }
  const uploadId = await client.upload(zip)
  const uploaded = await settle(() => client.uploadStatus(uploadId), timing)
  if (uploaded.status !== 'Succeeded') {
    throw new Error(`Upload did not succeed: ${failure(uploaded)}`)
  }
  if (mode === 'upload') return { submitted: false, skipped: null }
  const submitId = await client.submit(notes)
  const submitted = await settle(() => client.submitStatus(submitId), timing)
  if (submitted.status === 'Succeeded') return { submitted: true, skipped: null }
  if (blockedByPendingSubmission(submitted))
    return { submitted: false, skipped: failure(submitted) }
  throw new Error(`Submit did not succeed: ${failure(submitted)}`)
}
