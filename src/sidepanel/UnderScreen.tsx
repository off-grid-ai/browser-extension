// What lies under a secondary screen. The screen is glass over the panel's living field, so the
// chat under it stays mounted (its scroll and draft kept) but is not drawn and takes no focus:
// nothing under the glass may read as hidden content.

import type { ReactNode } from 'react'

export function UnderScreen(props: { readonly covered: boolean; readonly children: ReactNode }) {
  return (
    <div className={props.covered ? 'invisible contents' : 'contents'} inert={props.covered}>
      {props.children}
    </div>
  )
}
