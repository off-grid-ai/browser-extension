// The one real Transport implementation: fetch to loopback, streamed.
//
// A shell — no decisions, so it is excluded from coverage. The seam it satisfies is
// defined in shared/gateway/client.ts and exercised by a second implementation in the
// tests. Everything interesting about streaming (framing, partial chunks, malformed
// frames) is in shared/gateway/sse.ts where it can be tested in-process.

import type { Transport } from '@shared/gateway/client'

export const fetchTransport: Transport = {
  async request(url, init) {
    const res = await fetch(url, init)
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
