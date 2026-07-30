// The chat hook: owns the port connection.
//
// A SHELL — it wires a runtime port to the reducer in chat-state.ts and holds no decisions
// of its own. Excluded from coverage in vitest.config.ts; the transcript logic it drives is
// unit tested, and the wiring is covered by the Playwright e2e.

import { useCallback, useEffect, useRef, useState } from 'react'
import browser from 'webextension-polyfill'
import { CHAT_PORT, parseEvent, portFrame } from '@shared/messaging/port'
import { initialState, reduce, type ChatState } from './chat-state'

export type { Message } from './chat-state'

export interface UseChat extends ChatState {
  send(prompt: string, options: { model: string; pageText?: string; imageDataUrl?: string }): void
  cancel(): void
  clear(): void
}

export function useChat(): UseChat {
  const [state, setState] = useState<ChatState>(initialState)
  const portRef = useRef<browser.Runtime.Port | null>(null)

  useEffect(() => {
    const port = browser.runtime.connect({ name: CHAT_PORT })
    portRef.current = port

    port.onMessage.addListener((raw: unknown) => {
      const event = parseEvent(raw)
      if (event) {
        setState((s) => reduce(s, { type: 'event', event }))
      }
    })

    port.onDisconnect.addListener(() => {
      portRef.current = null
      setState((s) => reduce(s, { type: 'disconnected' }))
    })

    return () => {
      portRef.current = null
      port.disconnect()
    }
  }, [])

  const send = useCallback<UseChat['send']>((prompt, options) => {
    const trimmed = prompt.trim()
    if (!trimmed || !portRef.current) {
      return
    }
    setState((s) => reduce(s, { type: 'send', prompt: trimmed }))
    portRef.current.postMessage(
      portFrame({
        type: 'start',
        prompt: trimmed,
        model: options.model,
        ...(options.pageText === undefined ? {} : { pageText: options.pageText }),
        ...(options.imageDataUrl === undefined ? {} : { imageDataUrl: options.imageDataUrl })
      })
    )
  }, [])

  const cancel = useCallback(() => {
    portRef.current?.postMessage(portFrame({ type: 'cancel' }))
  }, [])

  const clear = useCallback(() => {
    setState((s) => reduce(s, { type: 'clear' }))
  }, [])

  return { ...state, send, cancel, clear }
}
