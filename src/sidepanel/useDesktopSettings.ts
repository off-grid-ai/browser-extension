// One section of Off Grid AI Desktop's settings, for a Settings tab here. A shell: the
// sections, what may be sent and the desktop's own behaviour are shared/bridge/settings.ts
// (tested) and the desktop.

import { useCallback, useEffect, useState } from 'react'
import type { SettingsBySection, SettingsSection } from '@shared/bridge/settings'
import { rpc } from './rpc'

export interface DesktopSettingsHandle<S extends SettingsSection> {
  /** Undefined while loading, null when the desktop is not paired or not running. */
  readonly value: SettingsBySection[S] | null | undefined
  readonly error: string | null
  change(patch: Record<string, unknown>): void
}

/** How often an open settings screen re-reads the desktop's values. */
const REREAD_MS = 5_000

export function useDesktopSettings<S extends SettingsSection>(
  section: S
): DesktopSettingsHandle<S> {
  const [value, setValue] = useState<SettingsBySection[S] | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)

  // The desktop owns these settings; this screen shows them. A change made in the desktop shows
  // here when the panel is looked at again, and within a few seconds while it is open.
  useEffect(() => {
    let live = true
    const read = (): void => {
      void rpc<SettingsBySection[S] | null>({ type: 'desktop.settings.get', section }).then(
        (v) => live && setValue(v ?? null)
      )
    }
    read()
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        read()
      }
    }, REREAD_MS)
    window.addEventListener('focus', read)
    return () => {
      live = false
      clearInterval(timer)
      window.removeEventListener('focus', read)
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
