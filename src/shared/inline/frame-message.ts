// What our framed pages (the save offer card, the login picker) post to the content script
// around them. The page can see these messages too, so they carry nothing but the frame's
// height and that it is done. The content script reads only messages whose source is its own
// frame's window.

/**
 * A framed page is opened with a ticket after `#`, which the worker issued (crypto.randomUUID)
 * to the content script for that tab, and trades it for what the frame shows.
 */
export const TICKET = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export type FrameMessage =
  | { readonly offgridFrame: 'size'; readonly height: number }
  /** Done. `refocus`: give focus back to the page's field (Esc), not to wherever it falls. */
  | { readonly offgridFrame: 'close'; readonly refocus: boolean }

/** Taller than any frame we draw; a frame asking for more is clamped, not obeyed. */
export const MAX_FRAME_HEIGHT = 480

export function parseFrameMessage(data: unknown): FrameMessage | null {
  if (typeof data !== 'object' || data === null) {
    return null
  }
  const m = data as { offgridFrame?: unknown; height?: unknown; refocus?: unknown }
  if (m.offgridFrame === 'close') {
    return { offgridFrame: 'close', refocus: m.refocus === true }
  }
  if (m.offgridFrame === 'size' && typeof m.height === 'number' && Number.isFinite(m.height)) {
    return {
      offgridFrame: 'size',
      height: Math.min(MAX_FRAME_HEIGHT, Math.max(0, Math.ceil(m.height)))
    }
  }
  return null
}

/** What a frame-message handler reads off the browser's `MessageEvent`. */
export interface FramePost {
  readonly source: unknown
  readonly origin: string
  readonly data: unknown
}

/** One of our frames: the page it loaded and the window it runs in. */
export interface PostingFrame {
  readonly src: string
  readonly contentWindow: unknown
}

/**
 * The frame that posted `e` and what it said, or null. A message counts only when it comes from
 * one of `frames`' own windows AND from the origin that frame loaded (our extension page), so
 * neither the page nor a page the frame was navigated to can drive our UI.
 */
export function messageFromFrame<F extends PostingFrame>(
  e: FramePost,
  frames: readonly F[]
): { readonly frame: F; readonly message: FrameMessage } | null {
  if (e.source === null || e.origin === 'null' || e.origin === '') {
    return null
  }
  const frame = frames.find((f) => e.source === f.contentWindow && f.src.startsWith(`${e.origin}/`))
  const message = frame ? parseFrameMessage(e.data) : null
  return frame && message ? { frame, message } : null
}
