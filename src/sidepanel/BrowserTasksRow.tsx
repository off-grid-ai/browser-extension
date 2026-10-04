// "Let Off Grid AI tasks use this browser": the one switch for web tasks in this browser
// (Tasks > Web Use > Default browser in the desktop). It asks for this build's permission from
// this click (debugger on Chromium, all-sites access on Firefox) and gives it back when turned
// off. Which permission, and the wording, are shared (tested).

import { useCallback, useEffect, useState } from 'react'
import browser from 'webextension-polyfill'
import { browserTasksHint } from '@shared/desktop/summary'
import { taskMode, taskPermission } from '@shared/bridge/task-access'
import { Row, Toggle } from './ui'

const manifest = browser.runtime.getManifest()
const mode = taskMode(
  [...(manifest.optional_permissions ?? []), ...(manifest.permissions ?? [])].map(String)
)
const PERMISSION = taskPermission(mode) as browser.Permissions.Permissions

export function BrowserTasksRow(props: { desktopWants: boolean }) {
  const [granted, setGranted] = useState(false)
  const refresh = useCallback(() => {
    void browser.permissions
      .contains(PERMISSION)
      .then(setGranted)
      .catch(() => setGranted(false))
  }, [])
  useEffect(refresh, [refresh])

  return (
    <Row
      label="Let Off Grid AI tasks use this browser"
      hint={browserTasksHint({ mode, granted, desktopWants: props.desktopWants })}
    >
      <Toggle
        label="Let Off Grid AI tasks use this browser"
        checked={granted}
        onChange={(on) =>
          void (
            on ? browser.permissions.request(PERMISSION) : browser.permissions.remove(PERMISSION)
          )
            .catch(() => false)
            .finally(refresh)
        }
      />
    </Row>
  )
}
