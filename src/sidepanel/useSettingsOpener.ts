import { useState } from 'react'
import type { PageId } from './SettingsScreen'

/** When Settings was last opened, and the page asked for (its list when none). */
export interface SettingsAt {
  readonly at: number
  readonly page?: PageId
}

/** Pressing Settings always lands on its list, from one of its own pages too; `page` goes straight
 *  to that page. */
export function useSettingsOpener(show: () => void) {
  const [at, setAt] = useState<SettingsAt>({ at: 0 })
  const open = (page?: PageId) => {
    setAt({ at: Date.now(), ...(page ? { page } : {}) })
    show()
  }
  return { at, open }
}
