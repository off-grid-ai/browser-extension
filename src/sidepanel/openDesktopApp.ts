// Open or focus Off Grid AI Desktop from a press in the panel. A shell: the link is
// shared/desktop/open-app.ts.

import { OPEN_APP_URL } from '@shared/desktop/open-app'

export function openDesktopApp(): void {
  const link = document.createElement('a')
  link.href = OPEN_APP_URL
  document.body.append(link)
  link.click()
  link.remove()
}
