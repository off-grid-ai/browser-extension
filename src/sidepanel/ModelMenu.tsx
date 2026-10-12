// The model picker: every text model the desktop has, on this device and remote, the way
// OGAD's Models screen lists them. Choosing one makes it the desktop's active model.

import { useState } from 'react'
import { CaretDown, Check, Cloud, Cube, Eye } from '@phosphor-icons/react'
import type { ModelCard, TextModelChoices } from '@shared/gateway/model-cards'
import { formatBytes } from '@shared/gateway/models'
import { Spinner } from './ui'

export interface ModelMenuProps {
  /** Shown on the button: the active model's name, or the runtime's id before choices load. */
  readonly label: string
  readonly choices: TextModelChoices | null
  readonly switching: string | null
  readonly onPick: (id: string) => void
  readonly onManage: () => void
}

export function ModelMenu(props: ModelMenuProps) {
  const [open, setOpen] = useState(false)
  const switchingTo = props.choices
    ? [...props.choices.onDevice, ...props.choices.remote].find((c) => c.id === props.switching)
    : undefined
  const shown = switchingTo?.name ?? props.choices?.current?.name ?? props.label

  return (
    <div className="relative min-w-0">
      <button
        type="button"
        aria-label={`Model: ${shown}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="og-press flex min-w-0 max-w-full items-center gap-1.5 rounded-md px-2 py-1 text-h3 text-text hover:bg-surface-light"
      >
        {props.switching && <Spinner />}
        <span className="truncate">{shown}</span>
        <CaretDown
          size={12}
          className={`shrink-0 text-text-muted transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open && (
        <>
          <button
            type="button"
            aria-label="Close model menu"
            tabIndex={-1}
            className="fixed inset-0 z-20 cursor-default"
            onClick={() => setOpen(false)}
          />
          <div
            role="menu"
            aria-label="Models"
            className="og-pop absolute left-0 top-full z-30 mt-1 max-h-[60vh] w-[300px] overflow-y-auto rounded-md border border-border-light bg-surface p-1"
            style={{ transformOrigin: 'top left' }}
          >
            {!props.choices && (
              <p className="px-2.5 py-2 text-meta text-text-muted">Loading models</p>
            )}
            {props.choices && (
              <>
                <Group
                  title="On this device"
                  icon={<Cube size={11} />}
                  cards={props.choices.onDevice}
                  {...props}
                  close={() => setOpen(false)}
                />
                <Group
                  title="Remote"
                  icon={<Cloud size={11} />}
                  cards={props.choices.remote}
                  {...props}
                  close={() => setOpen(false)}
                />
              </>
            )}
            <div className="mt-1 border-t border-border p-1">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false)
                  props.onManage()
                }}
                className="w-full rounded-md px-2 py-1.5 text-left text-meta text-text-muted hover:bg-surface-light hover:text-text"
              >
                Manage models
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

function Group(
  props: ModelMenuProps & {
    title: string
    icon: React.ReactNode
    cards: readonly ModelCard[]
    close: () => void
  }
) {
  if (props.cards.length === 0) {
    return null
  }
  return (
    <section>
      <h3 className="flex items-center gap-1.5 px-2.5 pb-1 pt-2 text-label uppercase tracking-wider text-text-muted">
        {props.icon}
        {props.title}
      </h3>
      {props.cards.map((card) => {
        const active = card.state === 'active'
        const meta = [
          card.org,
          card.params,
          card.remote ? null : card.sizeBytes ? formatBytes(card.sizeBytes) : null
        ]
          .filter(Boolean)
          .join(' · ')
        return (
          <button
            key={card.id}
            type="button"
            role="menuitemradio"
            aria-checked={active}
            disabled={props.switching !== null || card.disabled}
            title={card.reason}
            onClick={() => {
              props.close()
              if (!active) {
                props.onPick(card.id)
              }
            }}
            className={`flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left transition-colors disabled:opacity-60 ${
              active ? 'bg-primary/[0.07]' : 'hover:bg-surface-light'
            }`}
          >
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5">
                <span className={`truncate text-meta ${active ? 'text-primary' : 'text-text'}`}>
                  {card.name}
                </span>
                {card.vision && <Eye size={11} className="shrink-0 text-text-muted" />}
              </span>
              {card.reason && (
                <span className="block text-label text-text-muted">{card.reason}</span>
              )}
              {meta && <span className="block truncate text-label text-text-muted">{meta}</span>}
            </span>
            {props.switching === card.id ? (
              <Spinner />
            ) : (
              active && <Check size={13} weight="bold" className="og-check text-primary" />
            )}
          </button>
        )
      })}
    </section>
  )
}
