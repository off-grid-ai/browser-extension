// A paired browser whose Desktop is not answering. Panel polls every 2s and leaves this
// page on the first definitive Desktop answer.

import { ArrowClockwise, Desktop, GearSix } from '@phosphor-icons/react'
import { motion } from 'motion/react'
import { TextEffect } from '@offgrid/operator-ui/operator/text-effect'
import { Mark } from '@/ui/Mark'
import { PanelNav } from './PanelNav'
import { IconButton } from './IconButton'
import { DesktopAppActions } from './DesktopAppActions'
import { BASE, EASE, PRESS, RISE, SPRING } from './chat-motion'

export function DesktopOffline(props: {
  readonly host: string
  readonly onRetry: () => void
  readonly onSettings: () => void
}) {
  return (
    <main className="relative flex h-full flex-col font-mono text-text">
      <header className="relative z-10 flex items-center gap-1 border-b border-border bg-background/55 px-2 py-2 backdrop-blur-md">
        <Mark size={18} />
        <span className="flex-1 px-1.5 text-h3 font-light text-text">Off Grid AI</span>
        <IconButton label="Settings" onClick={props.onSettings}>
          <GearSix size={18} />
        </IconButton>
        <PanelNav />
      </header>
      <DesktopAway {...props} />
    </main>
  )
}

/** The block itself, also shown in an empty chat when the desktop goes away mid-session. */
export function DesktopAway(props: {
  readonly host: string
  readonly onRetry: () => void
  readonly onSettings: () => void
}) {
  return (
    <div className="flex flex-1 flex-col justify-end gap-5 px-3 py-3">
      <div className="flex flex-col items-start gap-3 px-1">
        <motion.span
          {...RISE}
          transition={SPRING}
          className="grid size-12 place-items-center rounded-md border border-border bg-surface/60 shadow-[0_0_28px_-10px_rgb(var(--og-rgb-primary)/0.25)] backdrop-blur-sm"
        >
          <Desktop size={26} className="text-text-muted" aria-hidden="true" />
        </motion.span>
        <div>
          <TextEffect
            as="h2"
            per="word"
            preset="fade-in-blur"
            speedReveal={1.6}
            className="text-h2 font-light tracking-tight text-text"
          >
            Start Off Grid AI Desktop
          </TextEffect>
          <motion.p
            {...RISE}
            transition={{ delay: 0.25, duration: BASE, ease: EASE }}
            className="mt-1 text-meta leading-relaxed text-text-muted"
          >
            This panel runs on Off Grid AI Desktop. Open the app and the panel connects by itself.
          </motion.p>
        </div>
      </div>
      <motion.div {...RISE} transition={{ ...RISE.transition, delay: 0.28 }}>
        <DesktopAppActions have />
      </motion.div>
      <motion.div
        {...RISE}
        transition={{ ...RISE.transition, delay: 0.3 }}
        role="status"
        className="flex items-center gap-2 rounded-md border border-border-light bg-surface/40 px-3 py-2"
      >
        <span
          aria-hidden="true"
          className="size-1.5 shrink-0 animate-pulse rounded-full bg-primary motion-reduce:animate-none"
        />
        <span className="min-w-0 flex-1 text-meta text-text-muted">
          Looking for Desktop at <code className="break-all text-text">{props.host}</code>
        </span>
        <IconButton label="Check now" onClick={props.onRetry}>
          <ArrowClockwise size={16} />
        </IconButton>
      </motion.div>
      <motion.button
        {...RISE}
        transition={{ ...RISE.transition, delay: 0.35 }}
        whileTap={PRESS}
        type="button"
        onClick={props.onSettings}
        className="self-start text-label text-text-muted hover:text-primary"
      >
        Change desktop address
      </motion.button>
    </div>
  )
}
