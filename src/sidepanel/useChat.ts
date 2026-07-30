// The chat hook: owns the port connection.
//
// A SHELL — it wires a runtime port to the reducer in chat-state.ts and holds no decisions
// of its own. Excluded from coverage in vitest.config.ts; the transcript logic it drives is
// unit tested, and the wiring is covered by the Playwright e2e.

import { useCallback, useEffect, useRef, useState } from 'react'
import browser from 'webextension-polyfill'
import { CHAT_PORT, parseEvent, portFrame } from '@shared/messaging/port'
import { historyFor, initialState, reduce, type ChatState } from './chat-state'
import { clearConversation, loadConversation, saveConversation } from './persistence'

export type { Message } from './chat-state'

export interface UseChat extends ChatState {
  send(prompt: string, options: { model: string; pageText?: string; imageDataUrl?: string }): void
  cancel(): void
  clear(): void
}

export function useChat(): UseChat {
  const [state, setState] = useState<ChatState>(initialState)
  const portRef = useRef<browser.Runtime.Port | null>(null)
  // The reducer state, mirrored in a ref so `send` can read the current transcript without
  // taking `state` as a dependency (which would rebuild the callback on every token).
  const stateRef = useRef<ChatState>(initialState)
  stateRef.current = state

  // Connecting is a function, not a one-shot effect, because an MV3 service worker is
  // terminated on idle and takes the port with it. Without the ability to reconnect, the
  // first idle timeout left the panel permanently unable to send.
  const connect = useCallback((): browser.Runtime.Port => {
    const port = browser.runtime.connect({ name: CHAT_PORT })

    port.onMessage.addListener((raw: unknown) => {
      const event = parseEvent(raw)
      if (event) {
        setState((s) => reduce(s, { type: 'event', event }))
      }
    })

    port.onDisconnect.addListener(() => {
      portRef.current = null
      // Only surface a dropped connection if a turn was actually in flight. An idle worker
      // shutdown is routine and must not paint an error over a settled transcript.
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

  // Restore the previous conversation once, on mount. Closing the panel destroys the React
  // tree, so without this every reopen started from nothing.
  useEffect(() => {
    let cancelled = false
    void loadConversation().then((turns) => {
      if (!cancelled && turns.length > 0) {
        setState((s) => (s.messages.length === 0 ? reduce(s, { type: 'restore', turns }) : s))
      }
    })
    return () => {
      cancelled = true
    }
  }, [])

  // Persist whenever a turn settles. Gated on `busy` so this writes once per exchange
  // rather than on every streamed token.
  useEffect(() => {
    if (!state.busy && state.messages.length > 0) {
      void saveConversation(historyFor(state))
    }
  }, [state])

  const send = useCallback<UseChat['send']>(
    (prompt, options) => {
      const trimmed = prompt.trim()
      if (!trimmed) {
        return
      }
      // Reconnect if the worker went away since the last message.
      const port = portRef.current ?? connect()

      // History is computed BEFORE the reducer appends this turn, and sent with the request.
      // The worker keeps no state of its own — see ChatCommand.history for why.
      const history = historyFor(stateRef.current)

      setState((s) => reduce(s, { type: 'send', prompt: trimmed }))
      port.postMessage(
        portFrame({
          type: 'start',
          prompt: trimmed,
          model: options.model,
          history,
          ...(options.pageText === undefined ? {} : { pageText: options.pageText }),
          ...(options.imageDataUrl === undefined ? {} : { imageDataUrl: options.imageDataUrl })
        })
      )
    },
    [connect]
  )

  const cancel = useCallback(() => {
    portRef.current?.postMessage(portFrame({ type: 'cancel' }))
  }, [])

  const clear = useCallback(() => {
    // Cancel anything in flight first, or its deltas land in the fresh transcript.
    portRef.current?.postMessage(portFrame({ type: 'cancel' }))
    setState((s) => reduce(s, { type: 'clear' }))
    void clearConversation()
  }, [])

  return { ...state, send, cancel, clear }
}
