import { MAX_RPC_PLAINTEXT_BYTES, SEALED_METADATA_BYTES } from '../bridge/limits'

// ARIA quotes page text, then the socket JSON quotes it again. Reserve that expansion
// and the reply envelope before the bridge adds AES-GCM and base64 overhead.
const budget = Math.floor((MAX_RPC_PLAINTEXT_BYTES - SEALED_METADATA_BYTES) / 2)
const bytes = (snapshot: unknown) => new TextEncoder().encode(JSON.stringify(snapshot)).length

/** Keep prefixes only, including when page text or metadata alone exceeds the wire budget. */
export function fitSnapshot<
  T extends {
    readonly elements: readonly unknown[]
    readonly headings?: readonly unknown[]
    readonly text: string
    readonly title: string
    readonly url: string
  }
>(snapshot: T, size: (value: T) => number = bytes): T & { readonly truncated?: true } {
  if (size(snapshot) <= budget) {
    return snapshot
  }
  let out: T & { readonly truncated?: true } = { ...snapshot, truncated: true }
  for (const key of ['elements', 'headings', 'text', 'title', 'url'] as const) {
    const value = out[key] ?? []
    let low = 0
    let high = value.length
    while (low < high) {
      const mid = Math.ceil((low + high) / 2)
      if (size({ ...out, [key]: value.slice(0, mid) }) <= budget) {
        low = mid
      } else {
        high = mid - 1
      }
    }
    out = { ...out, [key]: value.slice(0, low) }
    if (size(out) <= budget) {
      break
    }
  }
  return out
}
