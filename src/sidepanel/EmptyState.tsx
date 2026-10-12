// The new-chat screen: a greeting, the one-time site-access step (until it is granted), and
// one-tap starters, the way ChatGPT's extension opens.
//
// Page starters switch page context on for that turn, so "Summarize this page" does what it
// says without the user finding a toggle first.

import {
  Article,
  Globe,
  ListBullets,
  Question,
  ShieldCheck,
  Translate
} from '@phosphor-icons/react'
import { useState, type ReactNode } from 'react'
import type { SiteAccess } from './useSiteAccess'
import { Mark } from '@/ui/Mark'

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
  const [starting, setStarting] = useState(false)
  const start = (starter: Starter) => {
    setStarting(true)
    void props.onStarter(starter).finally(() => setStarting(false))
  }
  return (
    <div className="flex h-full flex-col justify-end gap-5 pb-1">
      <div className="og-rise flex flex-col items-start gap-3 px-1">
        <span className="grid size-12 place-items-center rounded-md border border-border bg-surface">
          <Mark size={26} />
        </span>
        <div>
          <h2 className="text-[18px] font-light tracking-tight text-text">What can I help with?</h2>
          <p className="mt-1 text-meta leading-relaxed text-text-muted">
            Uses your selected Off Grid AI Desktop. Model requests follow its local or remote model
            settings.
          </p>
        </div>
      </div>

      {props.access.granted === false && <AccessCard access={props.access} />}

      <div className="og-stagger grid grid-cols-2 gap-2">
        {STARTERS.map((starter) => (
          <button
            key={starter.label}
            type="button"
            disabled={props.disabled || starting}
            onClick={() => start(starter)}
            className="og-lift og-press group flex flex-col items-start gap-2.5 rounded-md border border-border-light bg-surface/40 p-3 text-left hover:border-text-disabled hover:bg-surface disabled:opacity-40"
          >
            <span className="grid h-7 w-7 place-items-center rounded-md bg-surface-light text-text-muted transition-colors group-hover:text-primary">
              {starter.icon}
            </span>
            <span>
              <span className="block text-meta text-text">{starter.label}</span>
              <span className="block text-label text-text-muted">{starter.hint}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

/** The one permission, asked once. After this the panel works on every tab. */
function AccessCard({ access }: { access: SiteAccess }) {
  return (
    <section
      aria-label="Site access"
      className="og-rise flex flex-col gap-3 rounded-md border border-primary/30 bg-primary/[0.05] p-3.5"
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
        <button
          type="button"
          onClick={() => void access.grant()}
          className="og-press rounded-md bg-primary px-3.5 py-1.5 text-label uppercase tracking-wider text-background hover:bg-primary-light"
        >
          Allow on all sites
        </button>
        <span className="flex items-center gap-1 text-label text-text-muted">
          <ShieldCheck size={12} /> Revoke any time in Settings
        </span>
      </div>
    </section>
  )
}
