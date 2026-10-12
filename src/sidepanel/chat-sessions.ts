// One chat per browser tab. Desktop keeps running when its view detaches.

import { parseRunEvent, portFrame, type ChatCommand } from '@shared/messaging/port'
import type { TaskControlIntent } from '@shared/agent/task-view'
import { initialState, reduce, transcriptFor, type ChatAction, type ChatState } from './chat-state'
import type { PersistedTurn } from '@shared/chat/persisted'
import { requestFor, promptTooLong, LONG_PROMPT_COPY } from './chat-request'
import { nextToSend, type Queued } from './composer-keys'
import { viewEffect, type ViewAction } from '@shared/chat/view-action'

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
  /** Messages written while a reply runs, sent when it ends (composer-keys.ts nextToSend). */
  readonly queue: readonly Queued[]
}

interface Live {
  chatId: string | null
  state: ChatState
  queue: Queued[]
  link: SessionLink | null
  /** Set when a turn is sent, cleared when it is saved: reading a chat never re-saves it. */
  dirty: boolean
  resumePending?: boolean
  /** What get() hands out: a new object per change, so a subscriber sees that it changed. */
  snap: Session
}

/** A browser tab's key carries its id to the worker, so a run drives that tab. */
export const tabIdOf = (tab: string): { tabId?: number } =>
  /^\d{1,15}$/.test(tab) ? { tabId: Number(tab) } : {}

const EMPTY: Session = { chatId: null, state: initialState, queue: [] }

export interface ChatSessions {
  get(tab: string): Session
  /** Whether the tab has had a chat shown in it since the panel opened. */
  has(tab: string): boolean
  /** Shows a chat in a tab: a saved one, or a fresh one (null). Detaches the previous view first. */
  open(tab: string, chat: { id: string; turns: readonly PersistedTurn[] } | null): void
  /**
   * Sends a start command for the tab's chat, showing `next` while it runs. The run reads and acts
   * in the chat's tab unless the command names another (`tabId`): the one in front, which is not
   * the chat's own tab while a desktop task's copy is showing.
   */
  start(
    tab: string,
    command: Omit<Extract<ChatCommand, { type: 'start' }>, 'type'>,
    next: ChatState
  ): void
  /** A local change to the transcript (showing another version) that should be saved. */
  edit(tab: string, action: ChatAction): void
  cancel(tab: string): void
  /** Detach or reattach a retained tab session through the existing resume command. */
  detach(tab: string, action: ViewAction): void
  attach(tab: string): void
  /** Pause, Continue, Resume or Take Over the task the tab's open run started. */
  control(tab: string, intent: Exclude<TaskControlIntent, 'stop'>): void
  /** A detail or a correction for the task the tab's open run started. */
  guide(tab: string, text: string): void
  /** Queues a message written while the reply runs; `now` sends it on its own, first. */
  enqueue(tab: string, text: string, now?: boolean): void
  /** Removes one queued message. */
  unqueue(tab: string, index: number): void
  /** Marks one queued message to go now, on its own, once the reply stops. */
  sendQueuedNow(tab: string, index: number): void
  /** Takes what goes next from the queue (nextToSend), leaving the rest queued. */
  takeNext(tab: string): string | null
  /** Gives `from`'s chat, run and all, to `to` when `to` has none: a chat started before the
   *  panel knew its tab belongs to that tab. */
  adopt(from: string, to: string): void
  /** The tab closed: its view detaches, and what it had is kept in the history. */
  drop(tab: string, action?: ViewAction): void
  subscribe(listener: () => void): () => void
}

function leave(s: Live, action: ViewAction): void {
  if (viewEffect(action) === 'cancel') {
    s.link?.post(portFrame({ type: 'cancel' }))
    return
  }
  const link = s.link
  s.link = null
  link?.close()
}

export function createChatSessions(deps: SessionDeps): ChatSessions {
  const sessions = new Map<string, Live>()
  const listeners = new Set<() => void>()
  const notify = (s?: Live) => {
    if (s) {
      s.snap = { chatId: s.chatId, state: s.state, queue: s.queue }
    }
    listeners.forEach((l) => l())
  }

  const live = (tab: string): Live => {
    let s = sessions.get(tab)
    if (!s) {
      s = { ...EMPTY, queue: [], link: null, dirty: false, snap: EMPTY }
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

  const tabFor = (s: Live) => [...sessions].find(([, value]) => value === s)?.[0] ?? ''

  const linkFor = (s: Live): SessionLink => {
    if (!s.link) {
      const link = deps.connect(
        (raw) => {
          const envelope = parseRunEvent(raw)
          if (envelope && s.link === link) {
            const { event, runId } = envelope
            if (s.resumePending && event.type === 'resume') {
              s.state = { ...s.state, runId }
              s.resumePending = false
            }
            if (runId !== s.state.runId) {
              return
            }
            if (event.type === 'identity' || event.type === 'resume') {
              s.chatId = event.conversationId
              deps.bind(tabFor(s), s.chatId)
            }
            if (event.type === 'resume') {
              s.dirty = true
            }
            apply(s, { type: 'event', event, runId, at: deps.now() })
          }
        },
        () => {
          if (s.link === link) {
            s.link = null
            // An idle worker shutdown is routine; only an in-flight turn is worth an error.
            if (s.state.busy) {
              apply(s, { type: 'disconnected' })
            } else {
              apply(s, { type: 'queue', signal: 'disconnected' })
            }
          }
        }
      )
      s.link = link
    }
    return s.link
  }

  const detach = (s: Live, action: ViewAction) => {
    leave(s, action)
    if (s.state.busy) {
      s.state = reduce(s.state, { type: 'disconnected' })
    }
    settle(s)
  }

  const leaveTab = (tab: string, action: ViewAction) => {
    const s = sessions.get(tab)
    if (s) {
      leave(s, action)
    }
  }

  const attach = (tab: string) => {
    const s = sessions.get(tab)
    if (s?.chatId && !s.link) {
      s.resumePending = true
      linkFor(s).post(portFrame({ type: 'resume', conversationId: s.chatId }))
    }
  }

  return {
    get: (tab) => sessions.get(tab)?.snap ?? EMPTY,
    has: (tab) => sessions.has(tab),

    open(tab, chat) {
      const s = live(tab)
      detach(s, chat ? 'switch-chat' : 'new-chat')
      s.chatId = chat?.id ?? null
      s.state = chat ? reduce(initialState, { type: 'restore', turns: chat.turns }) : initialState
      if (chat) {
        s.state = reduce(s.state, {
          type: 'event',
          event: { type: 'identity', conversationId: chat.id }
        })
      }
      s.dirty = false
      deps.bind(tab, s.chatId)
      attach(tab)
      notify(s)
    },

    start(tab, command, next) {
      const s = live(tab)
      if (promptTooLong(command.prompt)) {
        apply(s, {
          type: 'event',
          event: { type: 'error', kind: 'desktop', message: LONG_PROMPT_COPY }
        })
        return
      }
      const existing = s.chatId !== null
      if (s.chatId === null) {
        s.chatId = deps.newId()
        deps.bind(tab, s.chatId)
      }
      s.dirty = true
      const selected = s.state.messages.at(-1)
      const continuation =
        selected?.variants && selected.desktopConversationId
          ? {
              branch: true,
              ...(selected.desktopTurnIndex === undefined
                ? {}
                : { branchFrom: selected.desktopTurnIndex + 1 })
            }
          : {}
      const runId = deps.newId()
      s.resumePending = false
      s.state = { ...next, runId }
      linkFor(s).post(
        portFrame({
          type: 'start',
          ...tabIdOf(tab),
          ...requestFor({ ...continuation, ...command }, existing),
          conversationId: s.chatId,
          runId
        })
      )
      notify(s)
    },

    edit(tab, action) {
      const s = live(tab)
      const next = reduce(s.state, action)
      const selected = next.messages.at(-1)
      if (
        action.type === 'show' &&
        next.messages !== s.state.messages &&
        selected?.desktopConversationId
      ) {
        s.chatId = selected.desktopConversationId
        deps.bind(tab, s.chatId)
      }
      s.dirty = true
      s.state = next
      settle(s)
      notify(s)
    },

    cancel: (tab) => leaveTab(tab, 'stop'),
    detach: leaveTab,
    attach,

    control: (tab, intent) => sessions.get(tab)?.link?.post(portFrame({ type: 'control', intent })),

    guide: (tab, text) => sessions.get(tab)?.link?.post(portFrame({ type: 'guide', text })),

    enqueue(tab, text, now = false) {
      const s = live(tab)
      if (text.trim()) {
        s.queue = [...s.queue, now ? { text, now } : { text }]
        notify(s)
      }
    },

    unqueue(tab, index) {
      const s = live(tab)
      s.queue = s.queue.filter((_, i) => i !== index)
      notify(s)
    },

    sendQueuedNow(tab, index) {
      const s = live(tab)
      // One at a time: the one asked for now, the rest in order after it.
      s.queue = s.queue.map((q, i) =>
        i === index ? { text: q.text, now: true } : { text: q.text }
      )
      notify(s)
    },

    takeNext(tab) {
      const s = live(tab)
      const next = nextToSend(s.queue)
      s.queue = next?.rest ?? []
      notify(s)
      return next?.text ?? null
    },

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

    drop(tab, action = 'close-tab') {
      const s = sessions.get(tab)
      if (!s) {
        return
      }
      detach(s, action)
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
