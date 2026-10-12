// The debugger half of the desktop's tab driver: Chrome's chrome.debugger, attached only to the
// tabs a desktop task owns (the fence in socket-client.ts checks that before any call reaches
// here). With it the desktop drives the task tab with Playwright over the debugger protocol:
// trusted clicks and keys, screenshots of a tab in the background, cross-origin frames and file
// uploads. Chrome shows its "started debugging this browser" bar while a tab is attached.
// Pure: the browser API is passed in, so the logic is tested without a browser.

import type { SocketEvent } from './socket'
import { extensionNames, isForeignExtensionUrl } from '../agent/foreign-frames'

/** Attach attempts while clearing other extensions' frames, as playwriter tries. */
export const ATTACH_TRIES = 3
const CLEAR_SETTLE_MS = 50

/** Other extensions' frames in a tab: name them, or remove them so the debugger can attach. */
export interface ForeignFrames {
  find(tabId: number): Promise<readonly string[]>
  clear(tabId: number): Promise<number>
  /** This extension's id: its own frames are never foreign. */
  readonly ownId?: string
}

const NO_FOREIGN_FRAMES: ForeignFrames = { find: async () => [], clear: async () => 0 }

/** Chrome's refusal while another extension's frame is in the tab. */
export const FOREIGN_FRAME_REFUSAL =
  'Cannot access a chrome-extension:// URL of different extension'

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
  emit: (event: SocketEvent) => void,
  frames: ForeignFrames = NO_FOREIGN_FRAMES
): DebuggerTabs {
  const attached = new Set<number>()
  const explain = (tabId: number) => frames.find(tabId)

  api.onEvent.addListener((source, method, params) => {
    const tabId = source.tabId
    if (tabId === undefined || !attached.has(tabId)) {
      return
    }
    // Another extension's frame as a child target: let it go instead of passing it on, where
    // commands to it would end the whole session (playwriter does the same).
    const child = (params ?? {}) as { sessionId?: unknown; targetInfo?: { url?: unknown } }
    if (
      method === 'Target.attachedToTarget' &&
      frames.ownId !== undefined &&
      typeof child.sessionId === 'string' &&
      isForeignExtensionUrl(child.targetInfo?.url, frames.ownId)
    ) {
      void api
        .sendCommand(source, 'Target.detachFromTarget', { sessionId: child.sessionId })
        .catch(() => undefined)
      return
    }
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
    if (tabId === undefined || !attached.delete(tabId)) {
      return
    }
    void explain(tabId)
      .catch(() => [])
      .then((extensions) =>
        emit({
          event: 'cdp.detached',
          tabId,
          data: { reason, ...(extensions.length ? { extensions: [...extensions] } : {}) }
        })
      )
  })

  /** Chrome's refusal, naming the extensions whose frames caused it: "... (LastPass)". */
  const withBlockers = async (error: unknown, tabId: number): Promise<unknown> => {
    if (!(error instanceof Error) || !error.message.includes(FOREIGN_FRAME_REFUSAL)) {
      return error
    }
    const names = extensionNames(await explain(tabId).catch(() => []))
    return names.length ? new Error(`${error.message} (${names.join(', ')})`) : error
  }

  return {
    async attach(tabId) {
      if (attached.has(tabId)) {
        return
      }
      // Chrome refuses while another extension's frame is in the tab. Remove those frames and
      // try again, a few times, as extensions put them back (playwriter, shuvgeist).
      for (let attempt = 1; ; attempt += 1) {
        try {
          await api.attach({ tabId }, DEBUGGER_PROTOCOL)
          break
        } catch (error) {
          const refused = error instanceof Error && error.message.includes(FOREIGN_FRAME_REFUSAL)
          const removed =
            refused && attempt < ATTACH_TRIES ? await frames.clear(tabId).catch(() => 0) : 0
          if (removed === 0) {
            throw await withBlockers(error, tabId)
          }
          await new Promise((resolve) => setTimeout(resolve, CLEAR_SETTLE_MS))
        }
      }
      attached.add(tabId)
    },
    async detach(tabId) {
      if (!attached.delete(tabId)) {
        return
      }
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
