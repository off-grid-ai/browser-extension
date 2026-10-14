// One section of Off Grid AI Desktop's settings, for a Settings tab here. A shell: the
// sections, what may be sent and the desktop's own behaviour are shared/bridge/settings.ts
// (tested) and the desktop.

import { useCallback, useEffect, useState } from 'react'
import type { SettingsBySection, SettingsSection } from '@shared/bridge/settings'
import { createSettingsWatch } from '@shared/desktop/settings-watch'
import { rpc } from './rpc'

export interface DesktopSettingsHandle<S extends SettingsSection> {
  /** Undefined while loading, null when the desktop is not paired or not running. */
  readonly value: SettingsBySection[S] | null | undefined
  readonly error: string | null
  change(patch: Record<string, unknown>): void
}

/** How often open sections re-read when the desktop cannot be watched (older desktop, away). */
const FALLBACK_REREAD_MS = 30_000

/** One watch for the whole panel, however many sections are open. */
const desktopSettings = createSettingsWatch({
  watch: (since) =>
    rpc<number>({ type: 'desktop.settings.watch', ...(since === undefined ? {} : { since }) }),
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  fallbackMs: FALLBACK_REREAD_MS
})

export function useDesktopSettings<S extends SettingsSection>(
  section: S
): DesktopSettingsHandle<S> {
  const [value, setValue] = useState<SettingsBySection[S] | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)

  // The desktop owns these settings; this screen shows them. It re-reads when the desktop says
  // something changed, and when the panel is looked at again.
  useEffect(() => {
    let live = true
    const read = (): void => {
      void rpc<SettingsBySection[S] | null>({ type: 'desktop.settings.get', section }).then(
        (v) => live && setValue(v ?? null)
      )
    }
    const readWhenShown = (): void => {
      if (document.visibilityState === 'visible') {
        read()
      }
    }
    read()
    const unsubscribe = desktopSettings.subscribe(readWhenShown)
    window.addEventListener('focus', read)
    document.addEventListener('visibilitychange', readWhenShown)
    return () => {
      live = false
      unsubscribe()
      window.removeEventListener('focus', read)
      document.removeEventListener('visibilitychange', readWhenShown)
    }
  }, [section])

  const change = useCallback(
    (patch: Record<string, unknown>) => {
      void rpc<{ ok: boolean; value?: SettingsBySection[S]; error?: string }>({
        type: 'desktop.settings.set',
        section,
        patch
      }).then((r) => {
        if (r?.ok && r.value) {
          setValue(r.value)
          setError(null)
        } else {
          setError(r?.error ?? 'Off Grid AI Desktop did not save that.')
        }
      })
    },
    [section]
  )

  return { value, error, change }
}
