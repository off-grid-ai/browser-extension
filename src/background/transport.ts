// The one real Transport implementation: fetch to the selected desktop, streamed.
//
// A shell — no decisions, so it is excluded from coverage. The seam it satisfies is
// defined in shared/gateway/client.ts and exercised by a second implementation in the
// tests. Everything interesting about streaming (framing, partial chunks, malformed
// frames) is in shared/gateway/sse.ts where it can be tested in-process.

import type { Transport } from '@shared/gateway/client'
import browser from 'webextension-polyfill'
import { parsePrefs, PREFS_KEY } from '@shared/prefs/prefs'
import { configuredGateway, gatewayRequestUrl } from '@shared/gateway/endpoint'

export async function gatewayAddress(): Promise<string> {
  const prefs = parsePrefs((await browser.storage.local.get(PREFS_KEY))[PREFS_KEY])
  return configuredGateway(prefs.desktopAddress)
}

export const fetchTransport: Transport = {
  async request(url, init) {
    // Uint8Array is a valid BodyInit at runtime; the DOM lib's generic ArrayBufferLike
    // parameter is what trips the type, not the value.
    const res = await fetch(gatewayRequestUrl(url, await gatewayAddress()), {
      ...init,
      redirect: 'error',
      body: init.body as BodyInit | undefined
    } as RequestInit)
    return {
      ok: res.ok,
      status: res.status,
      text: () => res.text(),
      async *stream() {
        const reader = res.body?.getReader()
        if (!reader) {
          return
        }
        const decoder = new TextDecoder()
        try {
          for (;;) {
            const { done, value } = await reader.read()
            if (done) {
              // Flush any bytes the decoder is holding from a split multi-byte character.
              const tail = decoder.decode()
              if (tail) {
                yield tail
              }
              return
            }
            yield decoder.decode(value, { stream: true })
          }
        } finally {
          // On abort or an early break the reader must be released, or the connection
          // leaks and a later request can stall behind it.
          reader.releaseLock()
        }
      }
    }
  }
}
