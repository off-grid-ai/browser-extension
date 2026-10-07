// The debugger half of the desktop's tab driver: Chrome's chrome.debugger, attached only to the
// tabs a desktop task owns (the fence in socket-client.ts checks that before any call reaches
// here). With it the desktop drives the task tab with Playwright over the debugger protocol:
// trusted clicks and keys, screenshots of a tab in the background, cross-origin frames and file
// uploads. Chrome shows its "started debugging this browser" bar while a tab is attached.
// Pure: the browser API is passed in, so the logic is tested without a browser.

import type { SocketEvent } from './socket'

/** The protocol version Chrome's debugger API speaks. */
export const DEBUGGER_PROTOCOL = '1.3'

/** A tab, or a frame or worker session inside it. */
export interface DebuggerTarget {
  readonly tabId?: number
  readonly sessionId?: string
}

/** The part of chrome.debugger this uses. */
export interface DebuggerApi {
  attach(target: DebuggerTarget, version: string): Promise<void>
  detach(target: DebuggerTarget): Promise<void>
  sendCommand(target: DebuggerTarget, method: string, params?: object): Promise<unknown>
  readonly onEvent: {
    addListener(listener: (source: DebuggerTarget, method: string, params?: object) => void): void
  }
  readonly onDetach: {
    addListener(listener: (source: DebuggerTarget, reason: string) => void): void
  }
}

export interface DebuggerTabs {
  attach(tabId: number): Promise<void>
  detach(tabId: number): Promise<void>
  send(
    tabId: number,
    command: { method: string; params: Record<string, unknown>; sessionId?: string }
  ): Promise<unknown>
}

/**
 * Attach, command and detach task tabs, and report their protocol events to the desktop through
 * `emit`. Events from tabs this did not attach are never reported.
 */
export function createDebuggerTabs(
  api: DebuggerApi,
  emit: (event: SocketEvent) => void
): DebuggerTabs {
  const attached = new Set<number>()

  api.onEvent.addListener((source, method, params) => {
    const tabId = source.tabId
    if (tabId === undefined || !attached.has(tabId)) return
    emit({
      event: 'cdp.event',
      tabId,
      data: {
        method,
        params: params ?? {},
        ...(source.sessionId ? { sessionId: source.sessionId } : {})
      }
    })
  })
  // The user pressed Cancel on Chrome's bar, closed the tab or opened DevTools on it.
  api.onDetach.addListener((source, reason) => {
    const tabId = source.tabId
    if (tabId === undefined || !attached.delete(tabId)) return
    emit({ event: 'cdp.detached', tabId, data: { reason } })
  })

  return {
    async attach(tabId) {
      if (attached.has(tabId)) return
      await api.attach({ tabId }, DEBUGGER_PROTOCOL)
      attached.add(tabId)
    },
    async detach(tabId) {
      if (!attached.delete(tabId)) return
      await api.detach({ tabId }).catch(() => undefined)
    },
    async send(tabId, { method, params, sessionId }) {
      if (!attached.has(tabId)) {
        throw new Error('The debugger is not attached to that tab.')
      }
      return api.sendCommand(sessionId ? { tabId, sessionId } : { tabId }, method, params)
    }
  }
}
