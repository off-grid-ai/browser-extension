// "Open / Get Off Grid AI Desktop": the way to the app this panel runs on, wherever the panel
// cannot reach it. The labels and the download page are the shared rule every Off Grid AI app
// uses (@offgrid/features productAction); opening is the app's own link (openDesktopApp).

import browser from 'webextension-polyfill'
import { ArrowSquareOut, DownloadSimple } from '@phosphor-icons/react'
import { productAction } from '@offgrid/features/access'
import { Button } from './Button'
import { openDesktopApp } from './openDesktopApp'

const MAIN =
  'flex shrink-0 items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-meta text-background transition-shadow duration-300 hover:shadow-[0_0_22px_-6px_rgb(var(--og-rgb-primary)/0.95)]'
const QUIET =
  'flex shrink-0 items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-meta text-text-secondary transition-colors duration-300 hover:border-primary/60 hover:text-text'

export function DesktopAppActions(props: {
  /** The app is on this computer (this browser paired with it before): Open leads, else Get. */
  readonly have: boolean
}) {
  const open = productAction({ product: 'desktop', have: true })
  const get = productAction({ product: 'desktop' })
  const openButton = (main: boolean) => (
    <Button key="open" onClick={openDesktopApp} className={main ? MAIN : QUIET}>
      <ArrowSquareOut size={12} aria-hidden="true" />
      {open.label}
    </Button>
  )
  const getButton = (main: boolean) => (
    <Button
      key="get"
      onClick={() => void browser.tabs.create({ url: get.url ?? '' })}
      className={main ? MAIN : QUIET}
    >
      <DownloadSimple size={12} aria-hidden="true" />
      {get.label}
    </Button>
  )
  return (
    <div className="flex flex-wrap items-center gap-2">
      {props.have ? [openButton(true), getButton(false)] : [getButton(true), openButton(false)]}
    </div>
  )
}
