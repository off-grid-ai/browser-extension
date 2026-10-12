import { findHistoryConversation } from '@shared/chat/history'
// One-shot request routing for the worker: each validated Request maps to exactly one
// client call. A shell — no decisions, excluded from coverage. The validation is
// shared/messaging/contracts.ts and the behaviour is the shared/gateway clients, both tested.

import type { Request } from '@shared/messaging/contracts'
import { GatewayClient } from '@shared/gateway/client'
import { MediaClient, speakableText } from '@shared/gateway/media'
import { ModelsClient } from '@shared/gateway/models'
import { SettingsClient } from '@shared/gateway/settings'
import { fetchTransport } from './transport'
import { probeToolSupport } from './tool-support'
import { fillFromVault, fillNewLogin, fillPassword, siteInfo, vaultRequest } from './vault'
import { desktop } from './desktop'
import { settled } from '@shared/desktop/link'
import { syncBrowserTasks } from './browser-tasks'
import { changeChats, pullChats, syncOnPairing } from './chats'
import { capturePage, extractActiveTabText } from './tab-access'

export const gateway = new GatewayClient(fetchTransport)
export const media = new MediaClient(fetchTransport)
const models = new ModelsClient(fetchTransport)
export const settings = new SettingsClient(fetchTransport)

type Handler<T extends Request['type']> = (req: Extract<Request, { type: T }>) => Promise<unknown>

const HANDLERS: { [T in Request['type']]: Handler<T> } = {
  probe: () => gateway.probe(),
  listModels: () => gateway.probe(),
  pageText: () => extractActiveTabText(),
  capture: () => capturePage(),
  'models.inventory': async () => {
    const [inventory, text] = await Promise.all([
      models.inventory(),
      desktop.settings('text').catch(() => null)
    ])
    return inventory.ok
      ? { ...inventory, value: { ...inventory.value, modelsByTab: text?.modelsByTab } }
      : inventory
  },
  'models.activate': (r) => models.activate(r.id, r.kind),
  // Over the paired link: the gateway's role setter answers only on the desktop itself.
  'models.taskRole': (r) => settled(desktop.setTaskRole(r.task, r.role, r.id)),
  voices: () => settings.voices(),
  'tools.probe': (r) => probeToolSupport(r.model),
  transcribe: (r) => media.transcribe(r.audio),
  // Answers are markdown; strip it here, once, so no caller can forget.
  // Content-script-only requests: the worker never acts on them, whoever sends them.
  'agent.snapshot': async () => undefined,
  'agent.act': async () => undefined,
  'agent.end': async () => undefined,
  'agent.show': async () => undefined,
  'page.call': async () => undefined,
  'autofill.fill': async () => undefined,
  'autofill.newPassword': async () => undefined,
  'autofill.scan': async () => undefined,
  // Reading the link's state is also the moment to connect for web tasks, if now wanted,
  // and when chats first sync after pairing.
  'desktop.state': async () => {
    void syncBrowserTasks()
    const state = await desktop.state()
    syncOnPairing(state.paired && state.features?.pro === true)
    return state
  },
  'desktop.pair': () =>
    desktop.pair().catch((e: unknown) => ({
      error: e instanceof Error ? e.message : 'Could not reach Off Grid AI Desktop.'
    })),
  'desktop.settings.get': (r) => desktop.settings(r.section),
  // Changing Tasks may turn web tasks in this browser on or off: re-check the live link now.
  'desktop.settings.set': (r) =>
    desktop.setSettings(r.section, r.patch).then(
      (value) => {
        void syncBrowserTasks()
        return { ok: true, value }
      },
      (e: unknown) => ({ ok: false, error: e instanceof Error ? e.message : 'failed' })
    ),
  'chats.pull': () => pullChats(),
  'chats.page': (r) => desktop.conversationPage(r.params),
  'chats.read': (r) => findHistoryConversation((params) => desktop.conversationPage(params), r.id),
  'chats.change': (r) => changeChats(r.change),
  vault: (r) => vaultRequest(r.request),
  'vault.fill': (r) => fillFromVault(r.uuid, r.isTrusted),
  'vault.fillPassword': (r) =>
    fillPassword(r.password, r.isTrusted, { tabId: r.tabId, origin: r.origin }),
  'vault.fillNewLogin': (r) => fillNewLogin(r.isTrusted),
  'vault.site': () => siteInfo(),
  speak: (r) => media.speak(speakableText(r.text), r.voice)
}

export async function handleRequest(req: Request): Promise<unknown> {
  if (req.type !== 'desktop.state' && req.type !== 'desktop.pair') {
    const state = await desktop.state()
    if (!state.paired || !state.features?.pro) {
      return null
    }
  }
  return (HANDLERS[req.type] as Handler<typeof req.type>)(req as never)
}
