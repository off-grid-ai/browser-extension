// A task step's screenshot, only when it is certainly the task's tab. The browser captures
// whatever tab is in front of a window, not a tab by id, so the user switching tabs while the
// capture runs could put another page (a private one) into the task's replay. Any switch in that
// window from before the check to after the capture throws the image away.

export interface CaptureGuardDeps {
  /** Whether the task's tab is the one in front of its window now. */
  front(): Promise<boolean>
  /** The window's visible tab, as an image ('' when it could not be taken). */
  capture(): Promise<string>
  /** Calls `changed` on every tab switch in the window; returns what stops watching. */
  watch(changed: () => void): () => void
}

/** The image, or '' when the task's tab was not in front for the whole capture. */
export async function captureWhileFront(deps: CaptureGuardDeps): Promise<string> {
  let switched = false
  const stop = deps.watch(() => {
    switched = true
  })
  try {
    if (!(await deps.front())) {
      return ''
    }
    const image = await deps.capture().catch(() => '')
    if (switched || !(await deps.front())) {
      return ''
    }
    return image
  } finally {
    stop()
  }
}
