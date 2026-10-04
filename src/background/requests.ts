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
import { fillFromVault, fillPassword, siteInfo, vaultRequest } from './vault'
import { desktop } from './desktop'
import { syncBrowserTasks } from './browser-tasks'
import { deleteChat, pullChats, pushChat } from './chats'
import { capturePage, extractActiveTabText } from './tab-access'

export const gateway = new GatewayClient(fetchTransport)
export const media = new MediaClient(fetchTransport)
const models = new ModelsClient(fetchTransport)
const settings = new SettingsClient(fetchTransport)

type Handler<T extends Request['type']> = (req: Extract<Request, { type: T }>) => Promise<unknown>

const HANDLERS: { [T in Request['type']]: Handler<T> } = {
  probe: () => gateway.probe(),
  listModels: () => gateway.probe(),
  pageText: () => extractActiveTabText(),
  capture: () => capturePage(),
  'models.inventory': () => models.inventory(),
  'models.pull': (r) => models.pull(r.id),
  'models.progress': (r) => models.progress(r.id),
  'models.cancel': (r) => models.cancel(r.id),
  'models.activate': (r) => models.activate(r.id, r.kind),
  'models.delete': (r) => models.remove(r.id),
  'settings.get': () => settings.get(),
  'settings.update': (r) => settings.update(r.patch),
  voices: () => settings.voices(),
  'tools.probe': (r) => probeToolSupport(r.model),
  transcribe: (r) => media.transcribe(r.audio),
  // Answers are markdown; strip it here, once, so no caller can forget.
  // Content-script-only requests: the worker never acts on them, whoever sends them.
  'agent.snapshot': async () => undefined,
  'agent.act': async () => undefined,
  'autofill.fill': async () => undefined,
  'autofill.newPassword': async () => undefined,
  'autofill.scan': async () => undefined,
  // Reading the link's state is also the moment to connect for web tasks, if now wanted.
  'desktop.state': () => {
    void syncBrowserTasks()
    return desktop.state()
  },
  'desktop.pair': () =>
    desktop.pair().catch((e: unknown) => ({
      error: e instanceof Error ? e.message : 'Could not reach Off Grid AI Desktop.'
    })),
  'chats.pull': () => pullChats(),
  'chats.push': (r) => pushChat(r.id).catch(() => false),
  'chats.delete': (r) => deleteChat(r.id).catch(() => false),
  vault: (r) => vaultRequest(r.request),
  'vault.fill': (r) => fillFromVault(r.uuid, r.isTrusted),
  'vault.fillPassword': (r) => fillPassword(r.password, r.isTrusted),
  'vault.site': () => siteInfo(),
  speak: (r) => media.speak(speakableText(r.text), r.voice)
}

export function handleRequest(req: Request): Promise<unknown> {
  return (HANDLERS[req.type] as Handler<typeof req.type>)(req as never)
}
