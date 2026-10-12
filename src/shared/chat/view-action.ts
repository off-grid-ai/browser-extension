/** Desktop owns the run. Only an explicit Stop cancels it. */
export type ViewAction = 'stop' | 'new-chat' | 'switch-chat' | 'close-panel' | 'close-tab'

export function viewEffect(action: unknown): 'cancel' | 'detach' {
  return action === 'stop' ? 'cancel' : 'detach'
}

/** Carry the action to the observer; an unmarked abort also only detaches. */
export function leaveRun(controller: AbortController | undefined, action: ViewAction): void {
  controller?.abort(action)
}

/** A detached view does not own task resources that Desktop may still use. */
export function runDetached(signal: AbortSignal): boolean {
  return signal.aborted && viewEffect(signal.reason) === 'detach'
}
