// The debugger half of the desktop's tab driver: Chrome's chrome.debugger, attached only to the
// tabs a desktop task owns (the fence in socket-client.ts checks that before any call reaches
// here). With it the desktop drives the task tab with Playwright over the debugger protocol:
// trusted clicks and keys, screenshots of a tab in the background, cross-origin frames and file
// uploads. Chrome shows its "started debugging this browser" bar while a tab is attached.
//
// The task tab works in the background: the person's own tab and window never change. A
// hidden tab draws no frames and holds back input, so Playwright's clicks would wait out their
// stability check. Focus emulation makes Chrome treat the attached tab as focused and visible
// (Playwright's extension mode does the same, microsoft/playwright#43658); Chrome drops it
// when the debugger detaches.
// Pure: the browser API is passed in, so the logic is tested without a browser.

import type { SocketEvent } from './socket'
import { extensionNames, isForeignExtensionUrl } from '../agent/foreign-frames'
import { answeredHere } from './cdp-policy'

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

/**
 * How long focus emulation or a screenshot may take. A page showing a dialog (confirm(), alert())
 * can hold a command until the dialog closes; the task must not wait on that here, Desktop sees
 * the dialog and asks the person.
 */
export const QUICK_COMMAND_MS = 2_000

/** Step screens as JPEG at this quality stay well under the frame log's size cap. */
export const FRAME_QUALITY = 50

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
  /** The tab's screen as a JPEG data URL, in the background too; null when it cannot be had. */
  capture(tabId: number): Promise<string | null>
}

/** The command's answer, or a rejection once `ms` pass without one. */
function within<T>(ms: number, work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timed_out')), ms)
    work.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    )
  })
}

/** A navigation of the tab's own page (not a frame in it, not a child session). */
function isTopNavigation(source: DebuggerTarget, method: string, params?: object): boolean {
  const frame = (params as { frame?: { parentId?: unknown } } | undefined)?.frame
  return method === 'Page.frameNavigated' && !source.sessionId && frame?.parentId === undefined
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

  /**
   * Treat the tab as focused and visible. Off, then on: Chrome ignores a request for the state
   * it believes is set, and a page can drop back to hidden (a new renderer after a cross-site
   * navigation starts hidden). Best effort and bounded: a dialog on the page must not hang it.
   */
  const emulateFocus = async (tabId: number): Promise<void> => {
    const set = (enabled: boolean) =>
      within(
        QUICK_COMMAND_MS,
        api.sendCommand({ tabId }, 'Emulation.setFocusEmulationEnabled', { enabled })
      )
    await set(false)
      .then(() => set(true))
      .catch(() => undefined)
  }

  api.onEvent.addListener((source, method, params) => {
    const tabId = source.tabId
    if (tabId === undefined || !attached.has(tabId)) {
      return
    }
    if (isTopNavigation(source, method, params)) {
      void emulateFocus(tabId)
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
      await emulateFocus(tabId)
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
      // Commands that would take the person's focus are answered here (cdp-policy.ts).
      const local = answeredHere(method)
      if (local) {
        return local
      }
      return api.sendCommand(sessionId ? { tabId, sessionId } : { tabId }, method, params)
    },
    async capture(tabId) {
      if (!attached.has(tabId)) {
        return null
      }
      const shot = await within(
        QUICK_COMMAND_MS,
        api.sendCommand({ tabId }, 'Page.captureScreenshot', {
          format: 'jpeg',
          quality: FRAME_QUALITY
        })
      ).catch(() => null)
      const data = (shot as { data?: unknown } | null)?.data
      return typeof data === 'string' && data ? `data:image/jpeg;base64,${data}` : null
    }
  }
}
