// Whether the chat follows the stream: only while the reader is at the bottom, as the desktop
// does. Scrolled up to reread, new tokens do not pull them back down. Pure.

/** How close to the bottom still counts as at the bottom, in px. */
export const PINNED_SLACK_PX = 80

export function isPinned(el: {
  readonly scrollTop: number
  readonly clientHeight: number
  readonly scrollHeight: number
}): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight <= PINNED_SLACK_PX
}
