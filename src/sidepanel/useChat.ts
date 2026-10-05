// The chat hook: owns the port connection and the active chat's place in the library.
//
// A SHELL — it wires a runtime port to the reducer in chat-state.ts and the library store to
// shared/chat/library.ts, and holds no decisions of its own. Excluded from coverage; the
// transcript and library logic it drives are unit tested, and the wiring is covered by e2e.

import { useCallback, useEffect, useRef, useState } from 'react'
import browser from 'webextension-polyfill'
import { CHAT_PORT, parseEvent, portFrame, type ChatCommand } from '@shared/messaging/port'
import { EMPTY_LIBRARY, type ChatLibrary } from '@shared/chat/library'
import {
  historyFor,
  initialState,
  promptFor,
  reduce,
  transcriptFor,
  type ChatState
} from './chat-state'
import {
  loadLibrary,
  onLibrarySynced,
  pullFromDesktop,
  removeAllChats,
  removeChat,
  saveChat,
  type ChatOrigins
} from './library-store'

export type { Message } from './chat-state'

export type SendOptions = Omit<
  Extract<ChatCommand, { type: 'start' }>,
  'type' | 'prompt' | 'history'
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
  newChat(): void
  openChat(id: string): void
  deleteChat(id: string): void
  deleteAllChats(): void
}

export function useChat(): UseChat {
  const [state, setState] = useState<ChatState>(initialState)
  const [library, setLibrary] = useState<ChatLibrary>(EMPTY_LIBRARY)
  const [chatId, setChatId] = useState<string | null>(null)
  const [origins, setOrigins] = useState<ChatOrigins>({})
  const portRef = useRef<browser.Runtime.Port | null>(null)
  // Mirrors, so callbacks can read current values without rebuilding on every token.
  const stateRef = useRef<ChatState>(initialState)
  stateRef.current = state
  const chatIdRef = useRef<string | null>(null)
  chatIdRef.current = chatId
  // Set when a turn is sent, cleared when it is saved. Opening an old chat must not re-save
  // it, or merely reading a conversation would bump it to the top of the history.
  const dirtyRef = useRef(false)

  // Connecting is a function, not a one-shot effect, because an MV3 service worker is
  // terminated on idle and takes the port with it.
  const connect = useCallback((): browser.Runtime.Port => {
    const port = browser.runtime.connect({ name: CHAT_PORT })
    port.onMessage.addListener((raw: unknown) => {
      const event = parseEvent(raw)
      if (event) {
        setState((s) => reduce(s, { type: 'event', event, at: Date.now() }))
      }
    })
    port.onDisconnect.addListener(() => {
      portRef.current = null
      // An idle worker shutdown is routine; only an in-flight turn is worth an error.
      setState((s) => (s.busy ? reduce(s, { type: 'disconnected' }) : s))
    })
    portRef.current = port
    return port
  }, [])

  useEffect(() => {
    const port = connect()
    return () => {
      portRef.current = null
      port.disconnect()
    }
  }, [connect])

  // Load the library and resume the most recent chat, the way reopening ChatGPT lands you
  // back where you were.
  useEffect(() => {
    let cancelled = false
    void loadLibrary().then((loaded) => {
      if (cancelled) {
        return
      }
      setLibrary(loaded)
      const latest = loaded.chats[0]
      if (latest && stateRef.current.messages.length === 0 && chatIdRef.current === null) {
        setChatId(latest.id)
        setState(reduce(initialState, { type: 'restore', turns: latest.turns }))
      }
      // Then bring in chats from the desktop's list (and from the phone, via the desktop).
      void pullFromDesktop().then((pulled) => {
        if (!cancelled && pulled) {
          setLibrary(pulled.library)
          setOrigins(pulled.origins)
        }
      })
    })
    return () => {
      cancelled = true
    }
  }, [])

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

  // Save whenever a turn settles. Gated on `busy` so this writes once per exchange.
  useEffect(() => {
    if (!state.busy && dirtyRef.current && state.messages.length > 0 && chatId) {
      dirtyRef.current = false
      void saveChat(chatId, transcriptFor(state)).then(setLibrary)
    }
  }, [state, chatId])

  // `base` is the conversation the model sees (history is computed BEFORE this turn is
  // appended; the worker keeps no state); `next` is what the panel shows once it is sent.
  const post = useCallback(
    (prompt: string, options: SendOptions, turn: { base: ChatState; next: ChatState }) => {
      const port = portRef.current ?? connect()
      const history = historyFor(turn.base)
      if (chatIdRef.current === null) {
        setChatId(crypto.randomUUID())
      }
      dirtyRef.current = true
      setState(turn.next)
      port.postMessage(portFrame({ type: 'start', prompt, history, ...options }))
    },
    [connect]
  )

  const send = useCallback<UseChat['send']>(
    (prompt, options) => {
      const trimmed = prompt.trim()
      if (trimmed) {
        const base = stateRef.current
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
      const current = stateRef.current
      const answer = index ?? current.messages.length - 1
      const prompt = promptFor(current, answer)
      if (prompt && !current.busy) {
        // That answer stays as an earlier version (‹ 1/2 ›); what came after it goes.
        post(prompt, options, {
          base: reduce(current, { type: 'retract', index: answer }),
          next: reduce(current, { type: 'again', at: Date.now(), index: answer })
        })
      }
    },
    [post]
  )

  const askAgainFrom = useCallback<UseChat['askAgainFrom']>(
    (index, prompt, options) => {
      const current = stateRef.current
      const trimmed = prompt.trim()
      const base = reduce(current, { type: 'rewind', index })
      if (trimmed && base !== current) {
        post(trimmed, options, {
          base,
          next: reduce(base, { type: 'send', prompt: trimmed, at: Date.now() })
        })
      }
    },
    [post]
  )

  const showVersion = useCallback((index: number, version: number) => {
    dirtyRef.current = true
    setState((s) => reduce(s, { type: 'show', index, version }))
  }, [])

  const cancel = useCallback(() => {
    portRef.current?.postMessage(portFrame({ type: 'cancel' }))
  }, [])

  const newChat = useCallback(() => {
    // Cancel anything in flight first, or its deltas land in the fresh transcript.
    portRef.current?.postMessage(portFrame({ type: 'cancel' }))
    setChatId(null)
    setState(initialState)
  }, [])

  const openChat = useCallback(
    (id: string) => {
      const chat = library.chats.find((c) => c.id === id)
      if (!chat) {
        return
      }
      portRef.current?.postMessage(portFrame({ type: 'cancel' }))
      setChatId(chat.id)
      setState(reduce(initialState, { type: 'restore', turns: chat.turns }))
    },
    [library]
  )

  const deleteChat = useCallback(
    (id: string) => {
      if (id === chatIdRef.current) {
        newChat()
      }
      void removeChat(id).then(setLibrary)
    },
    [newChat]
  )

  const deleteAllChats = useCallback(() => {
    newChat()
    void removeAllChats().then(setLibrary)
  }, [newChat])

  return {
    ...state,
    chatId,
    library,
    origins,
    send,
    regenerate,
    askAgainFrom,
    showVersion,
    cancel,
    newChat,
    openChat,
    deleteChat,
    deleteAllChats
  }
}
