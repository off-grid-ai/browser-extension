// One chat in the history drawer: open it, rename it in place, or delete it after a confirm.
//
// Rows arrive in sequence when the drawer opens. One soft light follows the pointer from row to
// row (a shared layout highlight), the open chat keeps the emerald edge, and Rename and Delete
// slide in on hover or focus. Renaming and confirming settle in where the row was.

import { useState, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { PencilSimple, Trash } from '@phosphor-icons/react'
import { NavHighlight } from '@offgrid/operator-ui/operator/experience'
import { Button } from './Button'
import { EASE, PRESS, RISE, SPRING } from './chat-motion'

export interface Row {
  readonly id: string
  readonly title: string
  readonly snippet?: string
}

export interface HistoryRowProps {
  row: Row
  active: boolean
  origin?: string | undefined
  /** The pointer is over this row: the shared hover light sits under it. */
  hovered: boolean
  onHover: (id: string) => void
  /** Seconds to wait before arriving (rows cascade in when the drawer opens). */
  delay: number
  /** The title, with the search query lit where it matches. */
  title?: ReactNode
  onOpen: (id: string) => void
  onDelete: (id: string) => void
  onRename: (id: string, title: string) => void
}

const SETTLE = { initial: RISE.initial, animate: RISE.animate, transition: RISE.transition }
const ACTION =
  'grid h-6 w-6 translate-x-1 place-items-center rounded text-text-disabled opacity-0 transition-[opacity,translate,color,scale] duration-300 focus:translate-x-0 focus:opacity-100 active:scale-90 group-hover:translate-x-0 group-hover:opacity-100'

export function HistoryRow(props: HistoryRowProps) {
  const { row } = props
  const [mode, setMode] = useState<'view' | 'rename' | 'confirm'>('view')
  if (mode === 'rename') {
    return (
      <motion.li key="rename" {...SETTLE} className="rounded-md bg-surface-light px-2 py-1">
        <input
          aria-label={`Rename ${row.title}`}
          defaultValue={row.title}
          autoFocus
          maxLength={120}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              props.onRename(row.id, e.currentTarget.value)
              setMode('view')
            } else if (e.key === 'Escape') {
              e.preventDefault()
              setMode('view')
            }
          }}
          onBlur={(e) => {
            props.onRename(row.id, e.currentTarget.value)
            setMode('view')
          }}
          className="w-full bg-transparent text-h3 text-text focus:outline-none"
        />
      </motion.li>
    )
  }
  if (mode === 'confirm') {
    return (
      <motion.li
        key="confirm"
        {...SETTLE}
        role="alertdialog"
        aria-label={`Delete ${row.title}?`}
        className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-error/30 bg-surface-light px-2 py-1.5"
      >
        <span className="min-w-0 truncate text-meta text-text-secondary">
          Delete &quot;{row.title}&quot;? It goes from Off Grid AI Desktop too.
        </span>
        <span className="flex gap-1">
          <motion.button
            type="button"
            whileTap={PRESS}
            onClick={() => setMode('view')}
            className="rounded-md px-2 py-0.5 text-meta text-text-secondary hover:bg-surface-hover hover:text-text"
          >
            Keep
          </motion.button>
          <motion.button
            type="button"
            whileTap={PRESS}
            onClick={() => {
              setMode('view')
              props.onDelete(row.id)
            }}
            className="rounded-md bg-primary px-2 py-0.5 text-meta text-background"
          >
            Delete
          </motion.button>
        </span>
      </motion.li>
    )
  }
  return (
    <motion.li
      key="view"
      initial={{ opacity: 0, x: -8 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.35, ease: EASE, delay: props.delay }}
      onPointerEnter={() => props.onHover(row.id)}
      className="group relative isolate flex items-center gap-1 rounded-md pr-1"
    >
      {props.hovered && (
        <motion.span
          aria-hidden="true"
          layoutId="og-history-hover"
          transition={SPRING}
          className="pointer-events-none absolute inset-0 -z-20 rounded-md bg-surface-light"
        />
      )}
      <NavHighlight active={props.active} group="history" className="rounded-md" />
      <Button
        variant="ghost"
        onClick={() => props.onOpen(row.id)}
        className="min-w-0 flex-1 px-2 py-1.5 text-left"
      >
        <span className="flex items-center gap-1.5">
          <span
            className={`truncate text-h3 transition-[color,translate] [&_mark]:text-text duration-300 group-hover:translate-x-0.5 ${props.active ? 'text-text' : 'text-text-secondary group-hover:text-text'}`}
          >
            {props.title ?? row.title}
          </span>
          {props.origin && props.origin !== 'browser' && (
            <span className="shrink-0 rounded-full border border-border-light px-1.5 text-label text-text-muted">
              {props.origin === 'desktop' ? 'Desktop' : 'Phone'}
            </span>
          )}
        </span>
        {row.snippet && (
          <span className="block truncate text-meta text-text-muted">{row.snippet}</span>
        )}
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Rename ${row.title}`}
        title="Rename"
        onClick={() => setMode('rename')}
        className={`${ACTION} hover:text-text`}
      >
        <PencilSimple size={14} />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Delete ${row.title}`}
        title="Delete"
        onClick={() => setMode('confirm')}
        className={`${ACTION} delay-[40ms] hover:text-error`}
      >
        <Trash size={14} />
      </Button>
    </motion.li>
  )
}
