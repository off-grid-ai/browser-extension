// Small shared controls for the panel's secondary screens (Models, Settings, Vault).
//
// One definition each, so every screen has the same back header, tab pills, toggles and
// sliders (CLAUDE.md "Reuse before building"). Styling follows desktop docs/DESIGN.md:
// pill tabs with the active pill in surface + emerald, hairline cards, tiny uppercase labels.

import type { ReactNode } from 'react'
import { ArrowLeft } from '@phosphor-icons/react'
import { PanelNav } from './PanelNav'

export function Screen(props: {
  readonly title: string
  readonly onBack: () => void
  readonly children: ReactNode
  readonly actions?: ReactNode
}) {
  return (
    <section
      aria-label={props.title}
      className="absolute inset-0 z-10 flex flex-col bg-background font-mono"
    >
      <header className="flex items-center gap-2 border-b border-border px-2 py-2">
        <button
          type="button"
          onClick={props.onBack}
          className="flex items-center gap-1.5 rounded-md px-1.5 py-1 text-meta uppercase tracking-wider text-text-muted hover:text-primary"
        >
          <ArrowLeft size={14} /> Back
        </button>
        <h1 className="flex-1 text-h3 text-text">{props.title}</h1>
        {props.actions}
        <PanelNav />
      </header>
      <div className="flex-1 overflow-y-auto">{props.children}</div>
    </section>
  )
}

export function PillTabs<T extends string>(props: {
  readonly label: string
  readonly tabs: readonly { readonly id: T; readonly label: string }[]
  readonly value: T
  readonly onChange: (id: T) => void
}) {
  return (
    <div
      role="tablist"
      aria-label={props.label}
      className="flex gap-0.5 overflow-x-auto rounded-full border border-border-light p-0.5"
    >
      {props.tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={tab.id === props.value}
          onClick={() => props.onChange(tab.id)}
          className={`shrink-0 rounded-full px-2.5 py-1 text-label uppercase tracking-wider ${
            tab.id === props.value
              ? 'bg-surface-hover text-primary'
              : 'text-text-muted hover:text-text-secondary'
          }`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
}

export function SectionLabel({ children }: { readonly children: ReactNode }) {
  return (
    <h2 className="px-1 pb-1.5 pt-4 text-label uppercase tracking-wider text-text-muted">
      {children}
    </h2>
  )
}

export function Row(props: {
  readonly label: string
  readonly hint?: string
  readonly children: ReactNode
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border py-2.5">
      <div className="min-w-0">
        <div className="text-h3 text-text-secondary">{props.label}</div>
        {props.hint && <div className="text-meta text-text-muted">{props.hint}</div>}
      </div>
      <div className="shrink-0">{props.children}</div>
    </div>
  )
}

export function Toggle(props: {
  readonly label: string
  readonly checked: boolean
  readonly onChange: (value: boolean) => void
  readonly disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={props.label}
      aria-checked={props.checked}
      disabled={props.disabled}
      onClick={() => props.onChange(!props.checked)}
      className={`relative h-5 w-9 rounded-full border disabled:opacity-40 ${
        props.checked ? 'border-primary bg-primary/20' : 'border-border-light bg-surface-light'
      }`}
    >
      <span
        className={`absolute left-0.5 top-0.5 h-3.5 w-3.5 rounded-full transition-transform duration-150 ${
          props.checked ? 'translate-x-4 bg-primary' : 'translate-x-0 bg-text-muted'
        }`}
      />
    </button>
  )
}

export function Slider(props: {
  readonly label: string
  readonly value: number
  readonly min: number
  readonly max: number
  readonly step: number
  readonly onChange: (value: number) => void
  readonly hint?: string
}) {
  return (
    <div className="border-b border-border py-2.5">
      <div className="mb-1.5 flex items-baseline justify-between">
        <span className="text-h3 text-text-secondary">{props.label}</span>
        <span className="text-meta text-text-muted">
          {props.value}
          {props.hint ? ` · ${props.hint}` : ''}
        </span>
      </div>
      <input
        type="range"
        aria-label={props.label}
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
        className="w-full accent-primary"
      />
    </div>
  )
}

export function Select<T extends string | number>(props: {
  readonly label: string
  readonly value: T
  readonly options: readonly {
    readonly value: T
    readonly label: string
    readonly disabled?: boolean
  }[]
  readonly onChange: (value: T) => void
}) {
  return (
    <select
      aria-label={props.label}
      value={String(props.value)}
      onChange={(e) => {
        const picked = props.options.find((o) => String(o.value) === e.target.value)
        if (picked) {
          props.onChange(picked.value)
        }
      }}
      className="max-w-[180px] rounded-md border border-border-light bg-background px-2 py-1 text-meta text-text-secondary focus:border-primary focus:outline-none"
    >
      {props.options.map((o) => (
        <option key={String(o.value)} value={String(o.value)} disabled={o.disabled}>
          {o.label}
        </option>
      ))}
    </select>
  )
}

export function Spinner() {
  return (
    <span
      aria-hidden
      className="inline-block h-3 w-3 animate-spin rounded-full border border-text-muted border-t-transparent"
    />
  )
}
