// Uses the paired Desktop bridge, or reports that Desktop is unavailable.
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
  readonly bridgeUp: () => Promise<boolean>
  readonly hasPairing: () => Promise<boolean>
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
      definitive: false,
      paired: false,
      deviceName,
      desktopName: 'Off Grid AI Desktop'
    }),
    modelInventory: refuse,
    activateModel: refuse,
    voices: refuse,
    transcribe: refuse,
    speak: refuse,
    startChat: refuse,
    readChat: refuse,
    stopChat: async () => false,
    controlChat: async () => false,
    guideChat: async () => ({ accepted: false, reason: 'Desktop is not connected.' }),
    pair: () => Promise.reject(new Error(UNAVAILABLE_MESSAGE)),
    unpair: async () => undefined,
    vault: async (request) => ({ id: request.id, type: 'denied', reason: 'desktop_unavailable' }),
    conversationPage: refuse,
    listConversations: async () => [],
    putConversation: refuse,
    deleteConversation: refuse,
    selectConversationVersion: refuse,
    tools: async () => [],
    settings: async () => null,
    setSettings: async () => {
      throw new Error('desktop_unavailable')
    },
    watchSettings: async () => null,
    runTool: async () => ({ ok: false, output: UNAVAILABLE_MESSAGE }),
    latestTask: async () => null,
    stopTask: async () => false,
    reportMeeting: async () => false,
    setTaskRole: refuse,
    writing: () => Promise.reject(new Error('desktop_unavailable'))
  }
}

export function createSelectingLink(opts: SelectOptions): DesktopLink {
  const none = unavailableLink(opts.deviceName)
  const pick = async (): Promise<DesktopLink> => {
    if (await opts.bridgeUp()) {
      return opts.bridge
    }
    return none
  }
  return {
    modelInventory: async () => (await pick()).modelInventory(),
    activateModel: async (id, kind) => (await pick()).activateModel(id, kind),
    voices: async () => (await pick()).voices(),
    transcribe: async (audio) => (await pick()).transcribe(audio),
    speak: async (text, voice) => (await pick()).speak(text, voice),
    startChat: async (input) => (await pick()).startChat(input),
    readChat: async (id, cursor) => (await pick()).readChat(id, cursor),
    stopChat: async (id) => (await pick()).stopChat(id),
    controlChat: async (id, intent) => (await pick()).controlChat(id, intent),
    guideChat: async (id, text) => (await pick()).guideChat(id, text),
    async state() {
      if (await opts.bridgeUp()) {
        return opts.bridge.state()
      }
      return { ...(await none.state()), definitive: !(await opts.hasPairing()) }
    },
    pair: async () => (await pick()).pair(),
    // Always the bridge: a desktop that is away cannot be told, and the pairing is still forgotten.
    unpair: () => opts.bridge.unpair(),
    vault: async (request) => (await pick()).vault(request),
    conversationPage: async (params) => (await pick()).conversationPage(params),
    listConversations: async () => (await pick()).listConversations(),
    putConversation: async (c) => (await pick()).putConversation(c),
    deleteConversation: async (id) => (await pick()).deleteConversation(id),
    selectConversationVersion: async (id, messageId, direction) =>
      (await pick()).selectConversationVersion(id, messageId, direction),
    tools: async (task) => (await pick()).tools(task),
    runTool: async (name, args, tabId) => (await pick()).runTool(name, args, tabId),
    latestTask: async (since, taskId) => (await pick()).latestTask(since, taskId),
    stopTask: async (taskId) => (await pick()).stopTask(taskId),
    reportMeeting: async (platform) => (await pick()).reportMeeting(platform),
    setTaskRole: async (task, role, modelId) => (await pick()).setTaskRole(task, role, modelId),
    settings: async (section) => (await pick()).settings(section),
    setSettings: async (section, patch) => (await pick()).setSettings(section, patch),
    watchSettings: async (since) => (await pick()).watchSettings(since),
    writing: async (method, params) => (await pick()).writing(method, params)
  }
}
