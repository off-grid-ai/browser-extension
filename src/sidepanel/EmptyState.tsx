// The new-chat screen: a greeting and one-tap starters, the way ChatGPT's extension opens.
//
// Page starters switch page context on for that turn, so "Summarize this page" does what it
// says without the user finding a toggle first.

import { Article, ListBullets, Question, Translate } from '@phosphor-icons/react'
import type { ReactNode } from 'react'

export interface Starter {
  readonly label: string
  readonly prompt: string
  readonly usesPage: boolean
  readonly icon: ReactNode
}

export const STARTERS: readonly Starter[] = [
  {
    label: 'Summarize this page',
    prompt: 'Summarize this page in a few short paragraphs.',
    usesPage: true,
    icon: <Article size={16} />
  },
  {
    label: 'Key takeaways',
    prompt: 'List the key takeaways from this page as short bullets.',
    usesPage: true,
    icon: <ListBullets size={16} />
  },
  {
    label: 'Explain it simply',
    prompt: 'Explain what this page is about to someone new to the topic.',
    usesPage: true,
    icon: <Question size={16} />
  },
  {
    label: 'Translate to English',
    prompt: 'Translate the main content of this page into English.',
    usesPage: true,
    icon: <Translate size={16} />
  }
]

export function EmptyState(props: {
  readonly disabled: boolean
  readonly onStarter: (starter: Starter) => void
}) {
  return (
    <div className="flex h-full flex-col justify-end gap-4 pb-2">
      <div className="flex flex-col gap-1 px-1">
        <h2 className="text-h2 font-light text-text">What can I help with?</h2>
        <p className="text-meta text-text-muted">
          Runs on your machine through Off Grid AI Desktop. Nothing leaves loopback.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {STARTERS.map((starter) => (
          <button
            key={starter.label}
            type="button"
            disabled={props.disabled}
            onClick={() => props.onStarter(starter)}
            className="flex flex-col items-start gap-2 rounded-xl border border-border-light p-2.5 text-left text-meta text-text-secondary hover:border-text-disabled hover:bg-surface disabled:opacity-40"
          >
            <span className="text-text-muted">{starter.icon}</span>
            {starter.label}
          </button>
        ))}
      </div>
    </div>
  )
}
