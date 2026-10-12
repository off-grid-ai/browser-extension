// Chat history: every saved conversation, grouped by recency, searchable, renamable, deletable (with a confirm).
//
// Desktop supplies pages. Shared history logic owns request state; this renders it.

import { useEffect, useMemo, useState } from 'react'
import {
  Cube,
  GearSix,
  Key,
  MagnifyingGlass,
  NotePencil,
  PencilSimple,
  Trash,
  X
} from '@phosphor-icons/react'
import type { ReactNode } from 'react'
import { groupByRecency, type ChatLibrary } from '@shared/chat/library'
import {
  createHistory,
  shapeHistoryPage,
  SEARCH_OFFLINE,
  type HistoryRequest,
  type HistoryRow as DesktopHistoryRow,
  type HistoryState
} from '@shared/chat/history'
import { rpc } from './rpc'
import { IconButton } from './IconButton'

export interface HistoryDrawerProps {
  readonly requestPage?: HistoryRequest
  readonly library: ChatLibrary
  readonly activeId: string | null
  /** Where each chat started; chats from the desktop or phone are labelled. */
  readonly origins?: Record<string, string>
  readonly onOpen: (id: string) => void
  readonly onDelete: (id: string) => void
  readonly onRename: (id: string, title: string) => void
  readonly onNewChat: () => void
  readonly onClose: () => void
  /** Footer destinations (Models, Settings, Vault), ChatGPT's sidebar footer. */
  readonly onNavigate: (view: 'models' | 'settings' | 'vault') => void
}

interface Row {
  readonly id: string
  readonly title: string
  readonly snippet?: string
}

export function HistoryDrawer(props: HistoryDrawerProps) {
  const [query, setQuery] = useState('')

  const [history, setHistory] = useState<HistoryState>({
    query: '',
    page: null,
    loading: false,
    offline: false
  })
  const controller = useMemo(
    () => createHistory(props.requestPage ?? requestHistoryPage, setHistory),
    [props.requestPage]
  )
  useEffect(() => {
    controller.query(query)
  }, [controller, query, props.library])
  useEffect(() => () => controller.dispose(), [controller])
  const rows: readonly DesktopHistoryRow[] = history.page?.conversations ?? props.library.chats
  const sections = useMemo(() => {
    if (history.query && history.page) {
      return [{ heading: rows.length ? 'Results' : 'No matches', rows }]
    }
    return groupByRecency(rows, Date.now()).map((g) => ({ heading: g.group, rows: g.chats }))
  }, [rows, history.query, history.page])

  return (
    <div className="absolute inset-0 z-20 flex" role="dialog" aria-label="Chat history">
      <nav className="flex w-[85%] max-w-[320px] flex-col border-r border-border bg-surface">
        <div className="flex items-center gap-1 px-2 py-2">
          <IconButton label="Close history" onClick={props.onClose}>
            <X size={18} />
          </IconButton>
          <span className="flex-1 px-1 text-h3 text-text">Chats</span>
          <IconButton label="New chat" onClick={props.onNewChat}>
            <NotePencil size={18} />
          </IconButton>
        </div>

        <label className="mx-2 mb-2 flex items-center gap-2 rounded-md border border-border-light bg-background px-2 py-1.5 text-text-muted focus-within:border-primary">
          <MagnifyingGlass size={14} />
          <input
            aria-label="Search chats"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            maxLength={500}
            placeholder="Search chats"
            className="min-w-0 flex-1 bg-transparent text-h3 text-text placeholder:text-text-disabled focus:outline-none"
          />
        </label>

        <div className="flex-1 overflow-y-auto px-1 pb-3">
          {history.offline && history.query && (
            <p role="status" className="px-2 py-3 text-meta text-text-muted">
              {SEARCH_OFFLINE}
            </p>
          )}
          {rows.length === 0 && !history.query && (
            <p className="px-2 py-3 text-meta text-text-muted">
              {history.page
                ? 'No saved chats in Off Grid AI Desktop.'
                : 'No cached chats. Your saved chats stay in Off Grid AI Desktop.'}
            </p>
          )}
          {sections.map((section) => (
            <section key={section.heading} className="mb-2">
              <h2 className="px-2 pb-1 pt-2 text-label uppercase tracking-wider text-text-muted">
                {section.heading}
              </h2>
              <ul>
                {section.rows.map((row) => (
                  <HistoryRow
                    key={row.id}
                    row={row}
                    active={row.id === props.activeId}
                    origin={row.origin ?? props.origins?.[row.id]}
                    onOpen={props.onOpen}
                    onDelete={props.onDelete}
                    onRename={props.onRename}
                  />
                ))}
              </ul>
            </section>
          ))}
          {history.page?.nextCursor && (
            <button
              type="button"
              disabled={history.loading}
              onClick={() => controller.more()}
              className="rounded-md px-2 py-2 text-meta text-text-secondary hover:text-text"
            >
              Load more
            </button>
          )}
        </div>
        <div className="border-t border-border p-1">
          <FooterLink
            icon={<Key size={16} />}
            label="Vault"
            onClick={() => props.onNavigate('vault')}
          />
          <FooterLink
            icon={<Cube size={16} />}
            label="Models"
            onClick={() => props.onNavigate('models')}
          />
          <FooterLink
            icon={<GearSix size={16} />}
            label="Settings"
            onClick={() => props.onNavigate('settings')}
          />
        </div>
      </nav>
      {/* The scrim closes the drawer, the same as tapping outside ChatGPT's. */}
      <button
        type="button"
        aria-label="Close history"
        tabIndex={-1}
        onClick={props.onClose}
        className="flex-1 bg-black/30"
      />
    </div>
  )
}

function HistoryRow(props: {
  row: Row
  active: boolean
  origin?: string | undefined
  onOpen: (id: string) => void
  onDelete: (id: string) => void
  onRename: (id: string, title: string) => void
}) {
  const { row } = props
  const [mode, setMode] = useState<'view' | 'rename' | 'confirm'>('view')
  if (mode === 'rename') {
    return (
      <li className="rounded-md bg-surface-light px-2 py-1">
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
      </li>
    )
  }
  if (mode === 'confirm') {
    return (
      <li
        role="alertdialog"
        aria-label={`Delete ${row.title}?`}
        className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-surface-light px-2 py-1.5"
      >
        <span className="min-w-0 truncate text-meta text-text-secondary">
          Delete &quot;{row.title}&quot;? It goes from Off Grid AI Desktop too.
        </span>
        <span className="flex gap-1">
          <button
            type="button"
            onClick={() => setMode('view')}
            className="rounded-md px-2 py-0.5 text-meta text-text-secondary hover:text-text"
          >
            Keep
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('view')
              props.onDelete(row.id)
            }}
            className="rounded-md bg-primary px-2 py-0.5 text-meta text-background"
          >
            Delete
          </button>
        </span>
      </li>
    )
  }
  return (
    <li
      className={`group flex items-center gap-1 rounded-md pr-1 ${props.active ? 'bg-surface-hover' : 'hover:bg-surface-light'}`}
    >
      <button
        type="button"
        onClick={() => props.onOpen(row.id)}
        className="min-w-0 flex-1 px-2 py-1.5 text-left"
      >
        <span className="flex items-center gap-1.5">
          <span className="truncate text-h3 text-text-secondary">{row.title}</span>
          {props.origin && props.origin !== 'browser' && (
            <span className="shrink-0 rounded-full border border-border-light px-1.5 text-label uppercase tracking-wider text-text-muted">
              {props.origin === 'desktop' ? 'Desktop' : 'Phone'}
            </span>
          )}
        </span>
        {row.snippet && (
          <span className="block truncate text-meta text-text-muted">{row.snippet}</span>
        )}
      </button>
      <button
        type="button"
        aria-label={`Rename ${row.title}`}
        title="Rename"
        onClick={() => setMode('rename')}
        className="grid h-6 w-6 place-items-center rounded text-text-disabled opacity-0 hover:text-text focus:opacity-100 group-hover:opacity-100"
      >
        <PencilSimple size={14} />
      </button>
      <button
        type="button"
        aria-label={`Delete ${row.title}`}
        title="Delete"
        onClick={() => setMode('confirm')}
        className="grid h-6 w-6 place-items-center rounded text-text-disabled opacity-0 hover:text-error focus:opacity-100 group-hover:opacity-100"
      >
        <Trash size={14} />
      </button>
    </li>
  )
}

function FooterLink(props: { icon: ReactNode; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      className="flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left text-h3 text-text-secondary hover:bg-surface-light hover:text-text"
    >
      <span className="text-text-muted">{props.icon}</span>
      {props.label}
    </button>
  )
}

async function requestHistoryPage(params: import('@shared/chat/history').HistoryParams) {
  const raw = await rpc<unknown>({ type: 'chats.page', params })
  return raw === null ? null : shapeHistoryPage(raw)
}
