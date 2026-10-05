// After Unlock, the vault opens in Off Grid AI Desktop's own window, and the user types the
// master password there. The request returns at once, so the panel asks the vault's state
// until it is unlocked, the panel goes away, or the wait gives up. Pure; the panel supplies the calls.

export const UNLOCK_POLL_MS = 2000
export const UNLOCK_WAIT_MS = 2 * 60 * 1000

export interface UnlockWaitDeps {
  /** The vault's state now: 'unlocked', 'locked', or another gate. */
  gate(): Promise<string>
  sleep(ms: number): Promise<void>
  stopped(): boolean
  now(): number
}

/** Resolves true once the vault reports unlocked, false when stopped or out of time. */
export async function waitForUnlock(deps: UnlockWaitDeps): Promise<boolean> {
  const deadline = deps.now() + UNLOCK_WAIT_MS
  while (!deps.stopped() && deps.now() < deadline) {
    if ((await deps.gate()) === 'unlocked') {
      return true
    }
    await deps.sleep(UNLOCK_POLL_MS)
  }
  return false
}
