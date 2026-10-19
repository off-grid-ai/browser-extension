import { openSavedChat } from '@shared/chat/history'
import { rpc } from './rpc'
import { showVersionOf } from './desktop-versions'
// The chat hook: one chat per browser tab (chat-sessions.ts) and the library around them.
//
// A SHELL — it wires runtime ports and the tab the panel is beside to the session store, and
// the library store to shared/chat/library.ts, and holds no decisions of its own. Excluded
// from coverage; the sessions, transcript and library logic it drives are unit tested, and
// the wiring is covered by e2e.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import browser from 'webextension-polyfill'
import { CHAT_PORT, type ChatCommand } from '@shared/messaging/port'
import type { TaskControlIntent } from '@shared/agent/task-view'
import { EMPTY_LIBRARY, type ChatLibrary } from '@shared/chat/library'
import { historyFor, promptFor, reduce, type ChatState } from './chat-state'
import { createChatSessions, tabIdOf, type ChatSessions, type SessionLink } from './chat-sessions'
import { branchPoint } from './chat-request'
import { useActiveTab } from './useActiveTab'
import type { ViewAction } from '@shared/chat/view-action'
import type { QueueSignal } from './chat-queue'
import type { Queued } from './composer-keys'
import {
  loadLibrary,
  onLibrarySynced,
  pullFromDesktop,
  clearChatCache,
  removeChat,
  retitleChat,
  saveChat,
  type ChatOrigins
} from './library-store'

/** Which chat each tab shows, for as long as the browser session lasts. */
const TAB_CHATS_KEY = 'offgrid.tabChats'
type TabChats = Record<string, string>

export type { Message } from './chat-state'

export type SendOptions = Omit<
  Extract<ChatCommand, { type: 'start' }>,
  'type' | 'prompt' | 'history' | 'conversationId' | 'runId'
>

export interface UseChat extends ChatState {
  readonly chatId: string | null
  readonly library: ChatLibrary
  /** Where chats started, for the history list. */
  readonly origins: ChatOrigins
  send(prompt: string, options: SendOptions): void
  /** Ask the answer at `index` (the last by default) again as a new version. */
  regenerate(options: SendOptions, index?: number): void
  /** Ask the user message at `index` again, as `prompt`, dropping everything after it. */
  askAgainFrom(index: number, prompt: string, options: SendOptions): void
  /** Show another version of a regenerated answer. */
  showVersion(index: number, version: number): void
  cancel(): void
  /** Pause, Continue, Resume or Take Over the open turn's Desktop task. */
  controlTask(intent: Exclude<TaskControlIntent, 'stop'>): void
  /** A detail or a correction for the open turn's Desktop task. */
  guideTask(text: string): void
  newChat(): void
  openChat(id: string): void
  deleteChat(id: string): void
  renameChat(id: string, title: string): void
  clearCache(): void
  /** This tab's queued messages (composer-keys.ts). */
  readonly queue: readonly Queued[]
  enqueue(text: string, now?: boolean): void
  unqueue(index: number): void
  sendQueuedNow(index: number): void
  /** What goes next once the reply ends, taken off the queue. */
  takeNext(): string | null
  queueSignal(signal: QueueSignal): void
}

function useSession(sessions: ChatSessions, tab: string) {
  const [session, setSession] = useState(() => sessions.get(tab))
  useEffect(() => {
    sessions.attach(tab)
    setSession(sessions.get(tab))
    const unsubscribe = sessions.subscribe(() => setSession(sessions.get(tab)))
    return () => {
      unsubscribe()
      sessions.detach(tab, 'switch-chat')
    }
  }, [sessions, tab])
  return session
}

export function useChat(report: (message: string) => void): UseChat {
  const [library, setLibrary] = useState<ChatLibrary>(EMPTY_LIBRARY)
  const [loaded, setLoaded] = useState(false)
  const [origins, setOrigins] = useState<ChatOrigins>({})
  const tabChats = useRef<TabChats | null>(null)

  // The session manager stores run IDs and gives only matching events to the reducer.
  const sessions = useMemo<ChatSessions>(
    () =>
      createChatSessions({
        connect: (onEvent, onGone): SessionLink => {
          const port = browser.runtime.connect({ name: CHAT_PORT })
          port.onMessage.addListener(onEvent)
          port.onDisconnect.addListener(onGone)
          return { post: (frame) => port.postMessage(frame), close: () => port.disconnect() }
        },
        save: (id, turns) => void saveChat(id, turns).then(setLibrary),
        bind: (tab, id) => {
          const next = { ...(tabChats.current ?? {}) }
          if (id) {
            next[tab] = id
          } else {
            delete next[tab]
          }
          tabChats.current = next
          void browser.storage.session.set({ [TAB_CHATS_KEY]: next }).catch(() => undefined)
        },
        newId: () => crypto.randomUUID(),
        now: () => Date.now()
      }),
    []
  )

  const active = useActiveTab(
    useCallback((closed: string, action: ViewAction) => sessions.drop(closed, action), [sessions])
  )
  // The chat shown, and the page a run reads: they differ while a desktop task's copy is in front.
  const tab = active?.chat ?? ''
  const page = active?.page ?? tab
  // Plain state, not useSyncExternalStore: a store change then renders in the same batch as
  // the composer clearing, instead of a frame with the turn sent and its text still typed.
  const session = useSession(sessions, tab)
  const current = useRef(session)
  current.current = session

  // Load the library and which chat each tab had, then bring in the desktop's chats.
  useEffect(() => {
    let cancelled = false
    void Promise.all([
      loadLibrary(),
      browser.storage.session.get(TAB_CHATS_KEY).catch(() => ({}))
    ]).then(([lib, stored]) => {
      if (cancelled) {
        return
      }
      tabChats.current = ((stored as Record<string, unknown>)[TAB_CHATS_KEY] as TabChats) ?? {}
      setLibrary(lib)
      void pullFromDesktop()
        .then((pulled) => {
          if (!cancelled && pulled) {
            setLibrary(pulled.library)
            setOrigins(pulled.origins)
          }
          if (!cancelled) {
            setLoaded(true)
          }
        })
        .catch(() => {
          if (!cancelled) {
            setLoaded(true)
          }
        })
    })
    return () => {
      cancelled = true
    }
  }, [])

  // A tab shows the chat it had; one nobody used yet starts fresh, as ChatGPT's panel does.
  // Anything sent before the tab was known belongs to it.
  useEffect(() => {
    if (tab) {
      sessions.adopt('', tab)
    }
    if (loaded && tab && !sessions.has(tab)) {
      const id = tabChats.current?.[tab]
      const chat = id ? library.chats.find((c) => c.id === id) : undefined
      sessions.open(tab, chat ?? (id ? { id, turns: [] } : null))
    }
  }, [loaded, tab, library, sessions])

  useEffect(
    () =>
      onLibrarySynced((update) => {
        if (update.library) {
          setLibrary(update.library)
        }
        if (update.origins) {
          setOrigins(update.origins)
        }
      }),
    []
  )

  // `base` is the conversation the model sees (history is computed BEFORE this turn is
  // appended; the worker keeps no state); `next` is what the panel shows once it is sent.
  const post = useCallback(
    (prompt: string, options: SendOptions, turn: { base: ChatState; next: ChatState }) => {
      sessions.start(
        tab,
        { prompt, history: historyFor(turn.base), ...options, ...tabIdOf(page) },
        turn.next
      )
    },
    [sessions, tab, page]
  )

  const send = useCallback<UseChat['send']>(
    (prompt, options) => {
      const trimmed = prompt.trim()
      if (trimmed) {
        const base = current.current.state
        post(trimmed, options, {
          base,
          next: reduce(base, { type: 'send', prompt: trimmed, at: Date.now() })
        })
      }
    },
    [post]
  )

  const regenerate = useCallback<UseChat['regenerate']>(
    (options, index) => {
      const state = current.current.state
      const answer = index ?? state.messages.length - 1
      const prompt = promptFor(state, answer)
      if (prompt && !state.busy) {
        // That answer stays as an earlier version (‹ 1/2 ›); what came after it goes.
        post(
          prompt,
          { ...options, ...branchPoint(state, answer) },
          {
            base: reduce(state, { type: 'retract', index: answer }),
            next: reduce(state, { type: 'again', at: Date.now(), index: answer })
          }
        )
      }
    },
    [post]
  )

  const askAgainFrom = useCallback<UseChat['askAgainFrom']>(
    (index, prompt, options) => {
      const state = current.current.state
      const trimmed = prompt.trim()
      const base = reduce(state, { type: 'rewind', index })
      if (trimmed && base !== state) {
        post(
          trimmed,
          { ...options, ...branchPoint(state, index) },
          {
            base,
            next: reduce(base, { type: 'send', prompt: trimmed, at: Date.now() })
          }
        )
      }
    },
    [post]
  )

  const showVersion = useCallback(
    (index: number, version: number) =>
      showVersionOf({ ...current.current, index, version, tab, sessions, report }),
    [report, sessions, tab]
  )
  const cancel = useCallback(() => sessions.cancel(tab), [sessions, tab])
  const controlTask = useCallback(
    (intent: Exclude<TaskControlIntent, 'stop'>) => sessions.control(tab, intent),
    [sessions, tab]
  )
  const guideTask = useCallback((text: string) => sessions.guide(tab, text), [sessions, tab])
  const newChat = useCallback(() => sessions.open(tab, null), [sessions, tab])

  const openChat = useCallback(
    (id: string) => {
      const request = () =>
        rpc<import('@shared/chat/library').StoredChat>({ type: 'chats.read', id })
      openSavedChat({ library, id }, request, (row) => sessions.open(tab, row))
    },
    [library, sessions, tab]
  )

  const deleteChat = useCallback(
    (id: string) => {
      void removeChat(id)
        .then((next) => {
          setLibrary(next)
          if (id === current.current.chatId) {
            newChat()
          }
        })
        .catch((error: Error) => report(error.message))
    },
    [newChat, report]
  )

  const renameChat = useCallback((id: string, title: string) => {
    void retitleChat(id, title).then(setLibrary)
  }, [])

  const clearCache = useCallback(() => {
    void clearChatCache().then(setLibrary)
  }, [])

  const enqueue = useCallback(
    (text: string, now?: boolean) => sessions.enqueue(tab, text, now),
    [sessions, tab]
  )
  const unqueue = useCallback((i: number) => sessions.unqueue(tab, i), [sessions, tab])
  const sendQueuedNow = useCallback((i: number) => sessions.sendQueuedNow(tab, i), [sessions, tab])
  const takeNext = useCallback(() => sessions.takeNext(tab), [sessions, tab])

  return {
    ...session.state,
    queueSignal: useCallback(
      (signal: QueueSignal) => sessions.edit(tab, { type: 'queue', signal }),
      [sessions, tab]
    ),
    queue: session.queue,
    enqueue,
    unqueue,
    sendQueuedNow,
    takeNext,
    chatId: session.chatId,
    library,
    origins,
    send,
    regenerate,
    askAgainFrom,
    showVersion,
    cancel,
    controlTask,
    guideTask,
    newChat,
    openChat,
    deleteChat,
    renameChat,
    clearCache
  }
}
