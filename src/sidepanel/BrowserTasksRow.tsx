// "Let Off Grid AI tasks use this browser": the one switch for web tasks in this browser
// (Tasks > Web Use > Default browser in the desktop). It asks for all-sites access from this
// click and gives it back when turned off. The wording is shared/desktop/summary.ts (tested).

import { useCallback, useEffect, useState } from 'react'
import browser from 'webextension-polyfill'
import { browserTasksHint } from '@shared/desktop/summary'
import { ALL_SITES } from '@shared/bridge/task-access'
import { Row, Toggle } from './ui'

export function BrowserTasksRow(props: { desktopWants: boolean }) {
  const [granted, setGranted] = useState(false)
  const refresh = useCallback(() => {
    void browser.permissions
      .contains(ALL_SITES)
      .then(setGranted)
      .catch(() => setGranted(false))
  }, [])
  useEffect(refresh, [refresh])

  return (
    <Row
      label="Let Off Grid AI tasks use this browser"
      hint={browserTasksHint({ granted, desktopWants: props.desktopWants })}
    >
      <Toggle
        label="Let Off Grid AI tasks use this browser"
        checked={granted}
        onChange={(on) =>
          void (on ? browser.permissions.request(ALL_SITES) : browser.permissions.remove(ALL_SITES))
            .catch(() => false)
            .finally(refresh)
        }
      />
    </Row>
  )
}
