// One chat per browser tab, as ChatGPT's side panel keeps them: switching tabs shows that
// tab's chat, and a run started in one tab keeps streaming into its own chat while the user
// looks at another.
//
// Pure: the port and the library writes are injected, so the whole lifecycle is tested
// in-process (chat-sessions.test.ts). useChat.ts only wires it to the browser.

import { parseEvent, portFrame, type ChatCommand } from '@shared/messaging/port'
import { initialState, reduce, transcriptFor, type ChatAction, type ChatState } from './chat-state'
import type { PersistedTurn } from '@shared/chat/persisted'

/** A run's link to the worker: one per tab, so runs in two tabs never mix. */
export interface SessionLink {
  post(frame: unknown): void
  close(): void
}

export interface SessionDeps {
  connect(onEvent: (raw: unknown) => void, onGone: () => void): SessionLink
  /** A settled turn is written to the library. */
  save(chatId: string, turns: readonly PersistedTurn[]): void
  /** The tab's chat changed: remembered so reopening the panel finds it. */
  bind(tab: string, chatId: string | null): void
  newId(): string
  now(): number
}

export interface Session {
  readonly chatId: string | null
  readonly state: ChatState
}

interface Live {
  chatId: string | null
  state: ChatState
  link: SessionLink | null
  /** Set when a turn is sent, cleared when it is saved: reading a chat never re-saves it. */
  dirty: boolean
  /** What get() hands out: a new object per change, so a subscriber sees that it changed. */
  snap: Session
}

/** A browser tab's key carries its id to the worker, so a run drives the chat's own tab. */
export const tabIdOf = (tab: string): { tabId?: number } =>
  /^\d{1,15}$/.test(tab) ? { tabId: Number(tab) } : {}

const EMPTY: Session = { chatId: null, state: initialState }

export interface ChatSessions {
  get(tab: string): Session
  /** Whether the tab has had a chat shown in it since the panel opened. */
  has(tab: string): boolean
  /** Shows a chat in a tab: a saved one, or a fresh one (null). Stops that tab's run first. */
  open(tab: string, chat: { id: string; turns: readonly PersistedTurn[] } | null): void
  /** Sends a start command for the tab's chat, showing `next` while it runs. */
  start(
    tab: string,
    command: Omit<Extract<ChatCommand, { type: 'start' }>, 'type'>,
    next: ChatState
  ): void
  /** A local change to the transcript (showing another version) that should be saved. */
  edit(tab: string, action: ChatAction): void
  cancel(tab: string): void
  /** Gives `from`'s chat, run and all, to `to` when `to` has none: a chat started before the
   *  panel knew its tab belongs to that tab. */
  adopt(from: string, to: string): void
  /** The tab closed: its run stops, and what it had is kept in the history. */
  drop(tab: string): void
  subscribe(listener: () => void): () => void
}

export function createChatSessions(deps: SessionDeps): ChatSessions {
  const sessions = new Map<string, Live>()
  const listeners = new Set<() => void>()
  const notify = (s?: Live) => {
    if (s) {
      s.snap = { chatId: s.chatId, state: s.state }
    }
    listeners.forEach((l) => l())
  }

  const live = (tab: string): Live => {
    let s = sessions.get(tab)
    if (!s) {
      s = { ...EMPTY, link: null, dirty: false, snap: EMPTY }
      sessions.set(tab, s)
    }
    return s
  }

  /** Save whenever a turn settles: once per exchange, never mid-stream. */
  const settle = (s: Live) => {
    if (!s.state.busy && s.dirty && s.chatId && s.state.messages.length > 0) {
      s.dirty = false
      deps.save(s.chatId, transcriptFor(s.state))
    }
  }

  // By session, not by tab: a session can change key (adopt) while its run streams.
  const apply = (s: Live, action: ChatAction) => {
    s.state = reduce(s.state, action)
    settle(s)
    notify(s)
  }

  const linkFor = (s: Live): SessionLink => {
    if (!s.link) {
      const link = deps.connect(
        (raw) => {
          const event = parseEvent(raw)
          if (event && s.link === link) {
            apply(s, { type: 'event', event, at: deps.now() })
          }
        },
        () => {
          if (s.link === link) {
            s.link = null
            // An idle worker shutdown is routine; only an in-flight turn is worth an error.
            if (s.state.busy) {
              apply(s, { type: 'disconnected' })
            }
          }
        }
      )
      s.link = link
    }
    return s.link
  }

  /** Ends the tab's run (closing the port aborts it in the worker) and keeps what it had. */
  const stop = (s: Live) => {
    s.link?.close()
    s.link = null
    if (s.state.busy) {
      s.state = reduce(s.state, { type: 'disconnected' })
    }
    settle(s)
  }

  const cancel = (tab: string) => sessions.get(tab)?.link?.post(portFrame({ type: 'cancel' }))

  return {
    get: (tab) => sessions.get(tab)?.snap ?? EMPTY,
    has: (tab) => sessions.has(tab),

    open(tab, chat) {
      const s = live(tab)
      stop(s)
      s.chatId = chat?.id ?? null
      s.state = chat ? reduce(initialState, { type: 'restore', turns: chat.turns }) : initialState
      s.dirty = false
      deps.bind(tab, s.chatId)
      notify(s)
    },

    start(tab, command, next) {
      const s = live(tab)
      if (s.chatId === null) {
        s.chatId = deps.newId()
        deps.bind(tab, s.chatId)
      }
      s.dirty = true
      s.state = next
      linkFor(s).post(portFrame({ type: 'start', ...command, ...tabIdOf(tab) }))
      notify(s)
    },

    edit(tab, action) {
      const s = live(tab)
      s.dirty = true
      apply(s, action)
    },

    cancel,

    adopt(from, to) {
      const s = sessions.get(from)
      if (!s || sessions.has(to)) {
        return
      }
      sessions.delete(from)
      sessions.set(to, s)
      deps.bind(from, null)
      deps.bind(to, s.chatId)
      notify(s)
    },

    drop(tab) {
      const s = sessions.get(tab)
      if (!s) {
        return
      }
      stop(s)
      sessions.delete(tab)
      deps.bind(tab, null)
      notify()
    },

    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
  }
}
