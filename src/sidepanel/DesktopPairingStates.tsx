// Two states of the pairing card that end outside this panel: Desktop is not answering (open it
// or get it), and Desktop has no Pro (the shared licence line with its ways back).

import browser from 'webextension-polyfill'
import { ArrowClockwise } from '@phosphor-icons/react'
import { LICENCE_ACTION_LABEL, PRO_GET_URL, licenceLine } from '@offgrid/features/access'
import { motion } from 'motion/react'
import { IconButton } from './IconButton'
import { useArrive } from './alive-controls'
import { Button } from './Button'
import { DesktopAppActions } from './DesktopAppActions'
import { openDesktopApp } from './openDesktopApp'

const MAIN =
  'rounded-md bg-primary px-3 py-1.5 text-meta text-background transition-shadow duration-300 hover:shadow-[0_0_22px_-6px_rgb(var(--og-rgb-primary)/0.95)]'
const QUIET =
  'rounded-md border border-border px-3 py-1.5 text-meta text-text-secondary transition-colors duration-300 hover:border-primary/60 hover:text-text'

function Line(props: { text: string; again: string; onAgain: () => void }) {
  return (
    <div className="flex items-start justify-between gap-2">
      <p className="text-meta text-text-secondary">{props.text}</p>
      <IconButton label={props.again} variant="solid" onClick={props.onAgain}>
        <ArrowClockwise size={16} />
      </IconButton>
    </div>
  )
}

/** Desktop is not answering. `have`: this browser paired with it before, so the app is here. */
export function DesktopAway(props: { have: boolean; onRetry: () => void }) {
  const arrive = useArrive()
  return (
    <motion.div key="unavailable" {...arrive()} className="flex flex-col gap-2">
      <Line
        text="Off Grid AI Desktop is not answering. Open it, or get it if it is not on this computer. On another computer, check the desktop address in General settings."
        again="Retry"
        onAgain={props.onRetry}
      />
      <DesktopAppActions have={props.have} />
    </motion.div>
  )
}

/** Paired, and Desktop has no Pro: the same line and ways back the desktop and the phone show. */
export function NeedsPro(props: { onCheck: () => void }) {
  const arrive = useArrive()
  const line = licenceLine({ hasAccess: false, subject: 'browser', needsPro: true })
  return (
    <motion.div key="pro" {...arrive()} className="flex flex-col gap-2" role="status">
      <Line text={line?.text ?? ''} again="Check again" onAgain={props.onCheck} />
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => void browser.tabs.create({ url: PRO_GET_URL })} className={MAIN}>
          {LICENCE_ACTION_LABEL['get-pro']}
        </Button>
        <Button onClick={openDesktopApp} className={QUIET}>
          {LICENCE_ACTION_LABEL['open-desktop']}
        </Button>
      </div>
    </motion.div>
  )
}
