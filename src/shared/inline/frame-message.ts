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
