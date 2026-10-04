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

export function useDesktopSettings<S extends SettingsSection>(
  section: S
): DesktopSettingsHandle<S> {
  const [value, setValue] = useState<SettingsBySection[S] | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void rpc<SettingsBySection[S] | null>({ type: 'desktop.settings.get', section }).then((v) =>
      setValue(v ?? null)
    )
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
