// Guard: the stub gateway answers extension origins with CORS, as the desktop does. Firefox
// does not let extension pages skip CORS, so without these headers a Firefox e2e run shows
// "Not paired" against the stub while the real desktop works.

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startStubGateway, type StubGateway } from '../e2e/fixtures/gateway'

const PORT = 7893
const FIREFOX = 'moz-extension://0ff9a1d0-0000-4000-8000-00000000a11e'
const CHROME = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop'

let gateway: StubGateway
beforeAll(async () => {
  gateway = await startStubGateway('ok', PORT)
})
afterAll(() => gateway.close())

describe('stub gateway CORS', () => {
  it.each([FIREFOX, CHROME])('gives %s its own origin back', async (origin) => {
    const res = await fetch(`${gateway.url}/models`, { headers: { origin } })
    expect(res.headers.get('access-control-allow-origin')).toBe(origin)
  })

  it('answers a Firefox preflight with 204 and the methods the panel uses', async () => {
    const res = await fetch(`${gateway.url}/chat/completions`, {
      method: 'OPTIONS',
      headers: { origin: FIREFOX, 'access-control-request-method': 'POST' }
    })
    expect(res.status).toBe(204)
    expect(res.headers.get('access-control-allow-origin')).toBe(FIREFOX)
    expect(res.headers.get('access-control-allow-methods')).toContain('POST')
  })

  it('never reflects a web page origin', async () => {
    const res = await fetch(`${gateway.url}/models`, {
      headers: { origin: 'https://example.com' }
    })
    expect(res.headers.get('access-control-allow-origin')).toBeNull()
  })
})
