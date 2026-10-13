// The new-chat screen: a greeting, the one-time site-access step (until it is granted), and
// one-tap starters, the way ChatGPT's extension opens.
//
// Page starters switch page context on for that turn, so "Summarize this page" does what it
// says without the user finding a toggle first.
//
// It arrives in one breath: the mark, the greeting resolving word by word, then the starters in
// sequence. Starters lift toward the pointer and press on tap; the one asked works while the
// page is read.

import {
  ArrowUpRight,
  Article,
  Globe,
  ListBullets,
  Question,
  ShieldCheck,
  Translate
} from '@phosphor-icons/react'
import { useState, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { TextEffect } from '@offgrid/operator-ui/operator/text-effect'
import { TextShimmer } from '@offgrid/operator-ui/operator/text-shimmer'
import type { SiteAccess } from './useSiteAccess'
import { Mark } from '@/ui/Mark'
import { BASE, EASE, PRESS, RISE, SHIMMER, SPRING, STAGGER } from './chat-motion'

export interface Starter {
  readonly label: string
  readonly hint: string
  readonly prompt: string
  readonly usesPage: boolean
  readonly icon: ReactNode
}

export const STARTERS: readonly Starter[] = [
  {
    label: 'Summarize this page',
    hint: 'A few short paragraphs',
    prompt: 'Summarize this page in a few short paragraphs.',
    usesPage: true,
    icon: <Article size={16} />
  },
  {
    label: 'Key takeaways',
    hint: 'The points that matter',
    prompt: 'List the key takeaways from this page as short bullets.',
    usesPage: true,
    icon: <ListBullets size={16} />
  },
  {
    label: 'Explain it simply',
    hint: 'For someone new to it',
    prompt: 'Explain what this page is about to someone new to the topic.',
    usesPage: true,
    icon: <Question size={16} />
  },
  {
    label: 'Translate to English',
    hint: 'The main content',
    prompt: 'Translate the main content of this page into English.',
    usesPage: true,
    icon: <Translate size={16} />
  }
]

export function EmptyState(props: {
  readonly disabled: boolean
  /** Settles once the turn is sent, or refused. */
  readonly onStarter: (starter: Starter) => Promise<unknown>
  readonly access: SiteAccess
}) {
  // Reading the page takes a moment; the starters wait for it, so one click is one question.
  const [starting, setStarting] = useState<string | null>(null)
  const start = (starter: Starter) => {
    setStarting(starter.label)
    void props.onStarter(starter).finally(() => setStarting(null))
  }
  return (
    <div className="flex h-full flex-col justify-end gap-5 pb-1">
      <div className="flex flex-col items-start gap-3 px-1">
        <motion.span
          initial={{ opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={SPRING}
          className="grid size-12 place-items-center rounded-md border border-border bg-surface/60 shadow-[0_0_28px_-10px_rgb(var(--og-rgb-primary)/0.55)] backdrop-blur-sm"
        >
          <Mark size={26} />
        </motion.span>
        <div>
          <TextEffect
            as="h2"
            per="word"
            preset="fade-in-blur"
            speedReveal={1.6}
            className="text-[18px] font-light tracking-tight text-text"
          >
            What can I help with?
          </TextEffect>
          <motion.p
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.25, duration: BASE, ease: EASE }}
            className="mt-1 text-meta leading-relaxed text-text-muted"
          >
            Uses your selected Off Grid AI Desktop. Model requests follow its local or remote model
            settings.
          </motion.p>
        </div>
      </div>

      {props.access.granted === false && <AccessCard access={props.access} />}

      <div className="grid grid-cols-2 gap-2" aria-busy={starting !== null}>
        {STARTERS.map((starter, i) => (
          <StarterButton
            key={starter.label}
            starter={starter}
            delay={0.3 + i * STAGGER}
            disabled={props.disabled || starting !== null}
            working={starting === starter.label}
            onStart={() => start(starter)}
          />
        ))}
      </div>
    </div>
  )
}

/** One starter: arrives in sequence, lifts toward the pointer, gives under a press. */
function StarterButton(props: {
  starter: Starter
  delay: number
  disabled: boolean
  working: boolean
  onStart: () => void
}) {
  const { starter } = props
  return (
    <motion.button
      type="button"
      disabled={props.disabled}
      onClick={props.onStart}
      initial={RISE.initial}
      animate={RISE.animate}
      transition={{ ...RISE.transition, delay: props.delay }}
      {...(props.disabled ? {} : { whileHover: { y: -2 }, whileTap: PRESS })}
      className="group relative flex flex-col items-start gap-2.5 rounded-md border border-border-light bg-surface/40 p-3 text-left backdrop-blur-sm transition-[background-color,border-color,box-shadow] duration-300 hover:border-text-disabled hover:bg-surface/70 hover:shadow-[0_10px_24px_-16px_rgb(0_0_0/0.8)] disabled:opacity-40"
    >
      <span className="grid h-7 w-7 place-items-center rounded-md bg-surface-light text-text-muted transition-[color,scale,rotate] duration-300 group-enabled:group-hover:-rotate-6 group-enabled:group-hover:scale-110 group-hover:text-primary">
        {starter.icon}
      </span>
      <ArrowUpRight
        size={12}
        aria-hidden="true"
        className="absolute right-2.5 top-2.5 -translate-x-1 translate-y-1 text-text-muted opacity-0 transition-[opacity,translate] duration-300 group-enabled:group-hover:translate-0 group-enabled:group-hover:opacity-100"
      />
      <span>
        {props.working ? (
          <TextShimmer as="span" duration={1.4} className={`block text-meta ${SHIMMER}`}>
            {starter.label}
          </TextShimmer>
        ) : (
          <span className="block text-meta text-text">{starter.label}</span>
        )}
        <span className="block text-label text-text-muted">{starter.hint}</span>
      </span>
    </motion.button>
  )
}

/** The one permission, asked once. After this the panel works on every tab. */
function AccessCard({ access }: { access: SiteAccess }) {
  return (
    <motion.section
      aria-label="Site access"
      initial={RISE.initial}
      animate={RISE.animate}
      transition={{ ...RISE.transition, delay: 0.2 }}
      className="flex flex-col gap-3 rounded-md border border-primary/30 bg-primary/[0.05] p-3.5 backdrop-blur-sm"
    >
      <div className="flex items-start gap-2.5">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-primary/15 text-primary">
          <Globe size={16} />
        </span>
        <div>
          <h3 className="text-meta text-text">Allow once, works on every site</h3>
          <p className="mt-1 text-label leading-relaxed text-text-muted">
            Lets Off Grid AI read the page you are on, take screenshots, act on pages in Agent mode,
            and fill passwords. Pages are only read when you ask.
          </p>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <motion.button
          type="button"
          onClick={() => void access.grant()}
          whileHover={{ y: -1 }}
          whileTap={PRESS}
          className="rounded-md bg-primary px-3.5 py-1.5 text-label uppercase tracking-wider text-background hover:bg-primary-light"
        >
          Allow on all sites
        </motion.button>
        <span className="flex items-center gap-1 text-label text-text-muted">
          <ShieldCheck size={12} /> Revoke any time in Settings
        </span>
      </div>
    </motion.section>
  )
}
