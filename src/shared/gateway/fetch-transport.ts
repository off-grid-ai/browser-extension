// HTTP implementation of the existing Transport interface, with no browser API dependency.
import type { Transport } from './client'

export const fetchTransport: Transport = {
  async request(url, init) {
    // Uint8Array is a valid BodyInit at runtime; the DOM lib's generic ArrayBufferLike
    // parameter is what trips the type, not the value.
    const res = await fetch(url, {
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
