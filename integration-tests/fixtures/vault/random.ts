// Synthetic Desktop fixture only. This does not validate the Desktop vault implementation.
// Unbiased random selection over crypto.getRandomValues.
//
// `x % n` over a 32-bit draw favours small results whenever n does not divide 2^32. The
// fix is rejection sampling: discard draws at or above the largest multiple of n that fits,
// then reduce. The source is injectable so tests can drive the rejection path exactly.

/** Fills the buffer with uniformly random 32-bit values. */
export type RandomSource = (buf: Uint32Array) => void

export const cryptoRandom: RandomSource = (buf) => {
  crypto.getRandomValues(buf)
}

const TWO_32 = 2 ** 32
/**
 * A correct source rejects with probability < 1/2 per draw, so 128 straight rejections has
 * odds below 2^-128. Hitting this means the source is broken; failing loudly beats spinning.
 */
export const MAX_REJECTIONS = 128

/** Uniform integer in [0, n). */
export function randomInt(n: number, rng: RandomSource = cryptoRandom): number {
  if (!Number.isInteger(n) || n <= 0 || n > TWO_32) {
    throw new RangeError('randomInt: n must be an integer in [1, 2^32]')
  }
  const limit = Math.floor(TWO_32 / n) * n
  const buf = new Uint32Array(1)
  for (let i = 0; i < MAX_REJECTIONS; i += 1) {
    rng(buf)
    const x = buf[0] ?? 0
    if (x < limit) {
      return x % n
    }
  }
  throw new Error('randomInt: random source failed to produce an acceptable value')
}

/** One uniformly chosen element. Throws RangeError on an empty list (via randomInt). */
export function pick<T>(items: readonly T[], rng: RandomSource = cryptoRandom): T {
  return items[randomInt(items.length, rng)] as T
}

/** Fisher-Yates over a copy. */
export function shuffle<T>(items: readonly T[], rng: RandomSource = cryptoRandom): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1, rng)
    const tmp = out[i] as T
    out[i] = out[j] as T
    out[j] = tmp
  }
  return out
}
