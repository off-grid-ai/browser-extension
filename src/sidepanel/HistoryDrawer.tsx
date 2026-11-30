// Chat history: every saved conversation, grouped by recency, searchable, renamable, deletable (with a confirm).
//
// Desktop supplies pages. Shared history logic owns request state; this renders it.
//
// The drawer springs in from the left over a dimming, blurring scrim and springs back out; its
// chats cascade in, the search field lights while focused, and a fetch marks the list busy.

import { useEffect, useMemo, useState } from 'react'
import { motion, useIsPresent } from 'motion/react'
import {
  ChatsCircle,
  Cube,
  GearSix,
  Key,
  MagnifyingGlass,
  NotePencil,
  X
} from '@phosphor-icons/react'
import { TextShimmer } from '@offgrid/operator-ui/operator/text-shimmer'
import { Highlight, LiveStatus } from '@offgrid/operator-ui/operator/presence'
import type { ReactNode } from 'react'
import { groupByRecency, type ChatLibrary } from '@shared/chat/library'
import {
  createHistory,
  historyLoaded,
  shapeHistoryPage,
  SEARCH_OFFLINE,
  type HistoryRow as DesktopHistoryRow,
  type HistoryState
} from '@shared/chat/history'
import { listView } from '@shared/load-view'
import { rpc } from './rpc'
import { ListSkeleton, Working } from './alive-states'
import { IconButton } from './IconButton'
import { HistoryRow } from './HistoryRow'
import { EASE, PRESS, RISE, SHIMMER, SPRING, staggered } from './chat-motion'

export interface HistoryDrawerProps {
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
  /** Vault switched off in Settings: no way in from here. */
  readonly vaultOff?: boolean
}

export function HistoryDrawer(props: HistoryDrawerProps) {
  const [query, setQuery] = useState('')

  const [history, setHistory] = useState<HistoryState>({
    query: '',
    page: null,
    loading: false,
    offline: false
  })
  const controller = useMemo(() => createHistory(requestHistoryPage, setHistory), [])
  useEffect(() => {
    controller.query(query)
  }, [controller, query, props.library])
  useEffect(() => () => controller.dispose(), [controller])
  const rows: readonly DesktopHistoryRow[] = history.page?.conversations ?? props.library.chats
  // Nothing cached, or a search not answered yet: wait in a loading state, not "No chats".
  const waiting = listView(historyLoaded(history, props.library.chats.length), rows.length)
  // Rows cascade in only as the drawer opens; later pages and results arrive at once.
  const [opened, setOpened] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setOpened(true), 600)
    return () => clearTimeout(timer)
  }, [])
  const [hovered, setHovered] = useState<string | null>(null)
  // Leaving: the drawer no longer takes clicks or reads as open while it slides away.
  const present = useIsPresent()
  const sections = useMemo(() => {
    if (waiting === 'loading') {
      return []
    }
    if (history.query && history.page) {
      return [{ heading: rows.length ? 'Results' : 'No matches', rows }]
    }
    return groupByRecency(rows, Date.now()).map((g) => ({ heading: g.group, rows: g.chats }))
  }, [rows, history.query, history.page, waiting])

  return (
    <div
      className={`absolute inset-0 z-20 flex ${present ? '' : 'pointer-events-none'}`}
      role="dialog"
      aria-label="Chat history"
      aria-hidden={present ? undefined : true}
    >
      <motion.nav
        initial={{ x: '-100%' }}
        animate={{ x: 0 }}
        exit={{ x: '-100%', transition: { duration: 0.25, ease: EASE } }}
        transition={{ type: 'spring', stiffness: 380, damping: 38 }}
        className="flex w-[85%] max-w-80 flex-col border-r border-border bg-surface/85 shadow-[18px_0_40px_-24px_rgb(0_0_0/0.8)] backdrop-blur-xl"
      >
        <div className="flex items-center gap-1 px-2 py-2">
          <IconButton label="Close history" onClick={props.onClose}>
            <X size={18} />
          </IconButton>
          <span className="flex-1 px-1 text-h3 text-text">Chats</span>
          <IconButton label="New chat" onClick={props.onNewChat}>
            <NotePencil size={18} />
          </IconButton>
        </div>

        <label className="group mx-2 mb-2 flex items-center gap-2 rounded-md border border-border-light bg-background/60 px-2 py-1.5 text-text-muted transition-[border-color,background-color] duration-300 focus-within:border-primary/60 focus-within:bg-background/80">
          <MagnifyingGlass
            size={14}
            className="transition-[color,scale] duration-300 group-focus-within:scale-110 group-focus-within:text-primary"
          />
          <input
            aria-label="Search chats"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            maxLength={500}
            placeholder="Search chats"
            className="min-w-0 flex-1 bg-transparent text-h3 text-text placeholder:text-text-disabled focus:outline-none"
          />
        </label>

        <div
          aria-busy={history.loading}
          onPointerLeave={() => setHovered(null)}
          className="flex-1 overflow-y-auto px-1 pb-3"
        >
          {history.offline && history.query && (
            <LiveStatus className="px-2 py-3 text-meta text-text-muted">
              {SEARCH_OFFLINE}
            </LiveStatus>
          )}
          {waiting === 'loading' && (
            <>
              <Working className="px-2 pt-3">Loading chats</Working>
              <ListSkeleton />
            </>
          )}
          {waiting === 'empty' && !history.query && (
            <motion.p
              {...RISE}
              className="flex flex-col items-start gap-2 px-2 py-4 text-meta text-text-muted"
            >
              <ChatsCircle size={22} aria-hidden="true" className="text-text-disabled" />
              {history.page
                ? 'No saved chats in Off Grid AI Desktop.'
                : 'No cached chats. Your saved chats stay in Off Grid AI Desktop.'}
            </motion.p>
          )}
          {sections.map((section, s) => (
            <section key={section.heading} className="mb-2">
              <motion.h2
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.3, ease: EASE, delay: opened ? 0 : staggered(s * 3) }}
                className="px-2 pb-1 pt-2 text-label uppercase tracking-wider text-text-muted"
              >
                {section.heading}
              </motion.h2>
              <ul>
                {section.rows.map((row, i) => (
                  <HistoryRow
                    key={row.id}
                    row={row}
                    title={<Highlight text={row.title} query={history.query} />}
                    active={row.id === props.activeId}
                    origin={row.origin ?? props.origins?.[row.id]}
                    hovered={hovered === row.id}
                    onHover={setHovered}
                    delay={opened ? 0 : 0.08 + staggered(s * 3 + i, 10)}
                    onOpen={props.onOpen}
                    onDelete={props.onDelete}
                    onRename={props.onRename}
                  />
                ))}
              </ul>
            </section>
          ))}
          {history.page?.nextCursor && (
            <motion.button
              type="button"
              disabled={history.loading}
              whileTap={PRESS}
              onClick={() => controller.more()}
              className="rounded-md px-2 py-2 text-meta text-text-secondary hover:bg-surface-light hover:text-text"
            >
              {history.loading ? (
                <TextShimmer as="span" duration={1.4} className={SHIMMER}>
                  Load more
                </TextShimmer>
              ) : (
                'Load more'
              )}
            </motion.button>
          )}
        </div>
        <div className="border-t border-border p-1">
          {!props.vaultOff && (
            <FooterLink
              icon={<Key size={16} />}
              label="Vault"
              onClick={() => props.onNavigate('vault')}
            />
          )}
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
      </motion.nav>
      {/* The scrim closes the drawer, the same as tapping outside ChatGPT's. */}
      <motion.button
        type="button"
        aria-label="Close history"
        tabIndex={-1}
        onClick={props.onClose}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0, transition: { duration: 0.25 } }}
        transition={{ duration: 0.35, ease: EASE }}
        className="flex-1 bg-background/50 backdrop-blur-xs"
      />
    </div>
  )
}

function FooterLink(props: { icon: ReactNode; label: string; onClick: () => void }) {
  return (
    <motion.button
      type="button"
      whileTap={PRESS}
      transition={SPRING}
      onClick={props.onClick}
      className="group flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left text-h3 text-text-secondary hover:bg-surface-light hover:text-text"
    >
      <span className="text-text-muted transition-[color,translate] duration-300 group-hover:translate-x-0.5 group-hover:text-primary">
        {props.icon}
      </span>
      {props.label}
    </motion.button>
  )
}

async function requestHistoryPage(params: import('@shared/chat/history').HistoryParams) {
  const raw = await rpc<unknown>({ type: 'chats.page', params })
  return raw === null ? null : shapeHistoryPage(raw)
}
