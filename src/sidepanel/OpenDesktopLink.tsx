// "Open Off Grid AI Desktop", beside a note that says something is done there (download a model,
// add a server, export the vault): the note is never the end of the road. The label is the shared
// rule every Off Grid AI app uses (@offgrid/features productAction).

import { ArrowSquareOut } from '@phosphor-icons/react'
import { productAction } from '@offgrid/features/access'
import { Button } from './Button'
import { openDesktopApp } from './openDesktopApp'

export function OpenDesktopLink(props: { readonly className?: string }) {
  const open = productAction({ product: 'desktop', have: true })
  return (
    <Button
      onClick={openDesktopApp}
      className={`inline-flex w-fit items-center gap-1 text-meta text-primary hover:underline ${props.className ?? ''}`}
    >
      <ArrowSquareOut size={12} aria-hidden="true" />
      {open.label}
    </Button>
  )
}
