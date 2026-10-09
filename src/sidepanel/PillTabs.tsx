// Tab pills and the panel they control, wired as the WAI-ARIA tabs pattern.
//
// Only the selected tab sits in the Tab order (roving tabindex). Left and Right move between
// tabs and wrap, Home and End jump to the ends, and the tab that receives focus is selected at
// once (automatic activation: switching only re-renders a section, nothing slow). Each tab
// names the panel it controls, and the panel is labelled by the selected tab.
//
// Kept apart from ui.tsx so it renders in a test without the extension APIs PanelNav needs.

import { useRef, type KeyboardEvent, type ReactNode } from 'react'
import { nextTabIndex } from './tab-keys'

const tabId = (idBase: string, id: string) => `${idBase}-tab-${id}`
const tabPanelId = (idBase: string) => `${idBase}-panel`

export function PillTabs<T extends string>(props: {
  readonly label: string
  /** Unique on the page; ties the tabs to their TabPanel. `useId()` at the call site. */
  readonly idBase: string
  readonly tabs: readonly { readonly id: T; readonly label: string }[]
  readonly value: T
  readonly onChange: (id: T) => void
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const current = props.tabs.findIndex((tab) => tab.id === props.value)

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = nextTabIndex(event.key, Math.max(current, 0), props.tabs.length)
    const tab = next === null ? undefined : props.tabs[next]
    if (next === null || !tab) {
      return
    }
    event.preventDefault()
    refs.current[next]?.focus()
    props.onChange(tab.id)
  }

  return (
    <div
      role="tablist"
      aria-label={props.label}
      onKeyDown={onKeyDown}
      className="flex gap-0.5 overflow-x-auto rounded-full border border-border-light p-0.5"
    >
      {props.tabs.map((tab, index) => {
        const selected = tab.id === props.value
        return (
          <button
            key={tab.id}
            ref={(el) => {
              refs.current[index] = el
            }}
            id={tabId(props.idBase, tab.id)}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={tabPanelId(props.idBase)}
            tabIndex={selected || (current < 0 && index === 0) ? 0 : -1}
            onClick={() => props.onChange(tab.id)}
            className={`shrink-0 rounded-full px-2.5 py-1 text-label uppercase tracking-wider focus-visible:-outline-offset-2 ${
              selected
                ? 'bg-surface-hover text-primary'
                : 'text-text-muted hover:text-text-secondary'
            }`}
          >
            {tab.label}
          </button>
        )
      })}
    </div>
  )
}

/** The content a PillTabs list switches. One panel whose content follows the selected tab. */
export function TabPanel(props: {
  readonly idBase: string
  readonly value: string
  readonly className?: string
  readonly children: ReactNode
}) {
  return (
    <div
      role="tabpanel"
      id={tabPanelId(props.idBase)}
      aria-labelledby={tabId(props.idBase, props.value)}
      className={props.className}
    >
      {props.children}
    </div>
  )
}
