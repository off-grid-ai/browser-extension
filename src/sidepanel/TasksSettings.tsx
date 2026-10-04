// Settings > Tasks: web tasks from Off Grid AI Desktop in this browser. Same tab name as the
// desktop's settings, where the task itself is set up (Tasks > Web Use > Browser).

import { BrowserTasksRow } from './BrowserTasksRow'
import { usePairing } from './DesktopPairing'
import { Spinner } from './ui'

export function TasksSettings() {
  const { state } = usePairing()
  if (!state) {
    return (
      <p className="flex items-center gap-2 pt-4 text-meta text-text-muted">
        <Spinner /> Checking the desktop link
      </p>
    )
  }
  if (!state.paired || state.mode !== 'sync') {
    return (
      <p className="pt-4 text-meta leading-relaxed text-text-muted">
        Pair with Off Grid AI Desktop in Settings &gt; Desktop to run its web tasks in this browser.
      </p>
    )
  }
  return <BrowserTasksRow desktopWants={state.features?.browserTasks === true} />
}
