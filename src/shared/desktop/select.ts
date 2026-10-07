// Which desktop link answers: the paired bridge when Off Grid AI Desktop offers one, the demo
// desktop only when the user turned it on, otherwise an honest "not available" link.
//
// Callers keep one DesktopLink; this decides per call, so starting or updating the desktop
// takes effect without reloading the extension. The probe result is cached briefly so a
// burst of calls costs one round trip.

import type { Transport } from '../gateway/client'
import { DEFAULT_GATEWAY } from '../gateway/client'
import { BRIDGE_VERSION } from '../bridge/protocol'
import { DesktopLinkError, type DesktopLink, type LinkState } from './link'

export const PROBE_TTL_MS = 5_000
export const UNAVAILABLE_MESSAGE =
  'Off Grid AI Desktop is not running, or this version cannot pair with browsers yet.'

export interface SelectOptions {
  readonly bridge: DesktopLink
  /** The demo desktop, built on first use. */
  readonly demo: () => DesktopLink
  readonly demoEnabled: () => Promise<boolean>
  readonly bridgeUp: () => Promise<boolean>
  readonly deviceName: string
}

/** True when the desktop answers /v1/extension/info with a protocol version we speak. */
export function probeBridge(transport: Transport, baseUrl = DEFAULT_GATEWAY) {
  return async (): Promise<boolean> => {
    try {
      const res = await transport.request(`${baseUrl}/extension/info`, { method: 'GET' })
      if (!res.ok) {
        return false
      }
      const info = JSON.parse(await res.text()) as { v?: unknown }
      return info.v === BRIDGE_VERSION
    } catch {
      return false
    }
  }
}

/**
 * Remember a yes/no for `ttl` ms, per `key` (the desktop's address): a changed address is a
 * different desktop, so it is asked at once instead of reusing the last one's answer.
 */
export function cached(
  check: () => Promise<boolean>,
  now: () => number,
  { ttl = PROBE_TTL_MS, key = async () => '' }: { ttl?: number; key?: () => Promise<string> } = {}
) {
  let last: { key: string; at: number; value: Promise<boolean> } | null = null
  return async (): Promise<boolean> => {
    const current = await key()
    if (!last || last.key !== current || now() - last.at >= ttl) {
      last = { key: current, at: now(), value: check() }
    }
    return last.value
  }
}

/** The link when there is no desktop to talk to: empty, and says why. */
export function unavailableLink(deviceName: string): DesktopLink {
  const refuse = () => Promise.reject(new DesktopLinkError('not_paired', UNAVAILABLE_MESSAGE))
  return {
    state: async (): Promise<LinkState> => ({
      mode: 'unavailable',
      paired: false,
      deviceName,
      desktopName: 'Off Grid AI Desktop'
    }),
    pair: () => Promise.reject(new Error(UNAVAILABLE_MESSAGE)),
    vault: async (request) => ({ id: request.id, type: 'denied', reason: 'desktop_unavailable' }),
    listConversations: async () => [],
    putConversation: refuse,
    deleteConversation: refuse,
    tools: async () => [],
    settings: async () => null,
    setSettings: async () => {
      throw new Error('desktop_unavailable')
    },
    runTool: async () => ({ ok: false, output: UNAVAILABLE_MESSAGE }),
    latestTask: async () => null,
    stopTask: async () => false,
    setTaskRole: refuse
  }
}

export function createSelectingLink(opts: SelectOptions): DesktopLink {
  const none = unavailableLink(opts.deviceName)
  let demo: DesktopLink | null = null
  const pick = async (): Promise<DesktopLink> => {
    if (await opts.bridgeUp()) {
      return opts.bridge
    }
    if (await opts.demoEnabled()) {
      demo ??= opts.demo()
      return demo
    }
    return none
  }
  return {
    state: async () => (await pick()).state(),
    pair: async () => (await pick()).pair(),
    vault: async (request) => (await pick()).vault(request),
    listConversations: async () => (await pick()).listConversations(),
    putConversation: async (c) => (await pick()).putConversation(c),
    deleteConversation: async (id) => (await pick()).deleteConversation(id),
    tools: async () => (await pick()).tools(),
    runTool: async (name, args, tabId) => (await pick()).runTool(name, args, tabId),
    latestTask: async (since, taskId) => (await pick()).latestTask(since, taskId),
    stopTask: async (taskId) => (await pick()).stopTask(taskId),
    setTaskRole: async (task, role, modelId) => (await pick()).setTaskRole(task, role, modelId),
    settings: async (section) => (await pick()).settings(section),
    setSettings: async (section, patch) => (await pick()).setSettings(section, patch)
  }
}
