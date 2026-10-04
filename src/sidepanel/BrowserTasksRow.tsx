// "Let Off Grid AI tasks use this browser": the one switch for web tasks in this browser
// (Tasks > Web Use > Default browser in the desktop). It asks for the optional `debugger`
// permission from this click and gives it back when turned off. The wording is
// shared/desktop/summary.ts (tested).

import { useCallback, useEffect, useState } from 'react'
import browser from 'webextension-polyfill'
import { browserTasksHint } from '@shared/desktop/summary'
import { Row, Toggle } from './ui'

const DEBUGGER = { permissions: ['debugger'] as unknown as browser.Manifest.OptionalPermission[] }
// Offered where the build asks for it (Chromium). chrome.debugger itself only appears once granted.
const manifest = browser.runtime.getManifest()
const supported = [...(manifest.optional_permissions ?? []), ...(manifest.permissions ?? [])]
  .map(String)
  .includes('debugger')

export function BrowserTasksRow(props: { desktopWants: boolean }) {
  const [granted, setGranted] = useState(false)
  const refresh = useCallback(() => {
    void browser.permissions
      .contains(DEBUGGER)
      .then(setGranted)
      .catch(() => setGranted(false))
  }, [])
  useEffect(refresh, [refresh])

  return (
    <Row
      label="Let Off Grid AI tasks use this browser"
      hint={browserTasksHint({ supported, granted, desktopWants: props.desktopWants })}
    >
      <Toggle
        label="Let Off Grid AI tasks use this browser"
        checked={granted}
        disabled={!supported}
        onChange={(on) =>
          void (on ? browser.permissions.request(DEBUGGER) : browser.permissions.remove(DEBUGGER))
            .catch(() => false)
            .finally(refresh)
        }
      />
    </Row>
  )
}
