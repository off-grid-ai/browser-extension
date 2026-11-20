// "Let Off Grid AI tasks use this browser": the one switch for web tasks in this browser
// (Tasks > Web Use > Default browser in the desktop). It asks for all-sites access from this
// click and gives it back when turned off. Allowed while the desktop uses its own browser, the
// row offers "Use this browser": the same change as the Browser select below it.
// The wording is shared/desktop/summary.ts (tested).

import { useCallback, useEffect, useState } from 'react'
import browser from 'webextension-polyfill'
import { browserTasksHint } from '@shared/desktop/summary'
import { ALL_SITES } from '@shared/bridge/task-access'
import { Button } from './Button'
import { Row, Toggle } from './ui'

export function BrowserTasksRow(props: {
  desktopWants: boolean
  /** Sets Web Use's browser to Default browser; absent when the desktop does not offer it. */
  onUseHere?: (() => void) | undefined
}) {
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
      hint={browserTasksHint({
        granted,
        desktopWants: props.desktopWants,
        canUseHere: Boolean(props.onUseHere)
      })}
    >
      <span className="flex items-center gap-2">
        {granted && !props.desktopWants && props.onUseHere && (
          <Button
            variant="ghost"
            onClick={props.onUseHere}
            className="rounded-md border border-primary px-2 py-1 text-meta text-primary hover:bg-primary/10"
          >
            Use this browser
          </Button>
        )}
        <Toggle
          label="Let Off Grid AI tasks use this browser"
          checked={granted}
          onChange={(on) =>
            void (
              on ? browser.permissions.request(ALL_SITES) : browser.permissions.remove(ALL_SITES)
            )
              .catch(() => false)
              .finally(refresh)
          }
        />
      </span>
    </Row>
  )
}
