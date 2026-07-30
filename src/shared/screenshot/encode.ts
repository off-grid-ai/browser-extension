// Screenshot policy.
//
// captureVisibleTab returns a data URI, and everything we then decide about it is a policy
// question with a testable answer: is this actually an image we are willing to send, is it
// small enough to survive the request, and if not, how do we shrink it. The canvas resize
// itself is a DOM operation and lives in the shell; the decisions live here.

/** Formats we accept. Notably NOT svg+xml, which can carry script. */
export type ImageFormat = 'png' | 'jpeg'

const DATA_URL = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+=*)$/

export interface ParsedImage {
  readonly format: ImageFormat
  readonly base64: string
  /** Decoded byte length, derived from the base64 length without decoding. */
  readonly bytes: number
}

/**
 * Byte budget for a screenshot.
 *
 * A full 4K viewport PNG runs 8-12 MB, which is slow to base64 over a message port and
 * bloats the request the gateway has to buffer. 1.5 MB is comfortably enough for a legible
 * 1920-wide JPEG and keeps the round trip responsive.
 */
export const MAX_IMAGE_BYTES = 1_500_000

/** Longest edge we downscale to before re-encoding. */
export const MAX_IMAGE_EDGE = 1920

/**
 * Byte length of a base64 payload without allocating the decoded buffer.
 *
 * Every 4 base64 chars encode 3 bytes; trailing '=' padding each removes one byte.
 */
export function base64Bytes(base64: string): number {
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0
  return Math.floor((base64.length * 3) / 4) - padding
}

/** Parse and validate a data URI. Returns null for anything we will not forward. */
export function parseDataUrl(value: string): ParsedImage | null {
  const match = DATA_URL.exec(value)
  if (!match) {
    return null
  }
  const format = match[1] as ImageFormat
  const base64 = match[2] ?? ''
  if (base64.length === 0) {
    return null
  }
  return { format, base64, bytes: base64Bytes(base64) }
}

export interface ResizePlan {
  /** Whether the shell needs to re-encode at all. */
  readonly needsResize: boolean
  /** Scale factor to apply to both dimensions. 1 when no resize is needed. */
  readonly scale: number
  /** Format to re-encode as. */
  readonly format: ImageFormat
  /** JPEG quality, when re-encoding to jpeg. */
  readonly quality: number
}

/**
 * Decide how to fit a capture into the budget.
 *
 * Two independent reasons to re-encode: the image is physically larger than we need, or the
 * payload is over budget. A screenshot can be small in pixels and still over budget (a
 * dense page PNG compresses badly), so both are checked.
 *
 * Always targets JPEG when re-encoding: screenshots of rendered pages are photographic
 * enough that JPEG at 0.85 is 5-10x smaller than PNG with no legibility loss for a model.
 */
export function planResize(input: {
  width: number
  height: number
  bytes: number
  maxEdge?: number
  maxBytes?: number
}): ResizePlan {
  const { width, height, bytes } = input
  const maxEdge = input.maxEdge ?? MAX_IMAGE_EDGE
  const maxBytes = input.maxBytes ?? MAX_IMAGE_BYTES

  const longest = Math.max(width, height)
  const overSized = longest > maxEdge
  const overBudget = bytes > maxBytes

  if (!overSized && !overBudget) {
    return { needsResize: false, scale: 1, format: 'jpeg', quality: 0.85 }
  }

  // Dimension scale handles the oversized case. Guard against a zero/negative dimension
  // producing Infinity or a nonsense scale.
  const dimensionScale = overSized && longest > 0 ? maxEdge / longest : 1

  // For the over-budget case, approximate: payload scales with area, so the linear scale
  // needed is sqrt(budget / bytes). Applied on top of the dimension scale, then floored so
  // we never scale a legible screenshot into unreadability — below 0.35 the text is gone
  // and a smaller image is worse than a truncated one.
  const budgetScale = overBudget && bytes > 0 ? Math.sqrt(maxBytes / bytes) : 1
  const scale = Math.max(0.35, Math.min(dimensionScale, budgetScale))

  return { needsResize: true, scale, format: 'jpeg', quality: 0.85 }
}
