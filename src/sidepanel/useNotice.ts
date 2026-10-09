// The panel's single notice, built from whatever a producer reported. A failure that needs
// site access becomes a one-click fix: grant, then retry what failed. A shell.

import { useCallback, useState } from 'react'
import type { Notice, NoticeInput } from './Banner'
import type { SiteAccess } from './useSiteAccess'

export function useNotice(access: SiteAccess): [Notice | null, (n: NoticeInput) => void] {
  const [notice, setNotice] = useState<Notice | null>(null)
  const report = useCallback(
    (input: NoticeInput) => {
      if (input === null || typeof input === 'string') {
        setNotice(input === null ? null : { text: input })
        return
      }
      setNotice({
        text: `${input.text} Allow it once and it works on every site; pages are only read when you ask.`,
        tone: 'action',
        action: {
          label: 'Allow on all sites',
          run: () =>
            void access.grant().then((ok) => {
              if (ok) {
                setNotice(null)
                input.retry()
              }
            })
        }
      })
    },
    [access]
  )
  return [notice, report]
}
