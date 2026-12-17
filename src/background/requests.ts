import { findHistoryConversation } from '@shared/chat/history'
// One-shot request routing for the worker: each validated Request maps to exactly one
// client call. A shell — no decisions, excluded from coverage. The validation is
// shared/messaging/contracts.ts and the shared Desktop link, both tested.

import type { Request } from '@shared/messaging/contracts'
import { probeDesktopModels } from '@shared/desktop/model-probe'
import { mediaResult } from '@shared/desktop/media-link'
import { probeToolSupport } from './tool-support'
import { fillFromVault, fillNewLogin, fillPassword, siteInfo, vaultRequest } from './vault'
import { desktop } from './desktop'
import { desktopErrorCopy } from '@shared/desktop/desktop-errors'
import { settled } from '@shared/desktop/link'
import { parseConversation } from '@shared/desktop/merge'
import { syncBrowserTasks } from './browser-tasks'
import { changeChats, pullChats, syncOnPairing } from './chats'
import { capturePage, extractActiveTabText } from './tab-access'

type Handler<T extends Request['type']> = (req: Extract<Request, { type: T }>) => Promise<unknown>

const HANDLERS: { [T in Request['type']]: Handler<T> } = {
  probe: () => probeDesktopModels(desktop),
  listModels: () => probeDesktopModels(desktop),
  pageText: () => extractActiveTabText(),
  capture: () => capturePage(),
  'models.inventory': async () => {
    const [inventory, text] = await Promise.all([
      mediaResult(desktop.modelInventory()),
      desktop.settings('text').catch(() => null)
    ])
    return inventory.ok
      ? { ...inventory, value: { ...inventory.value, modelsByTab: text?.modelsByTab } }
      : inventory
  },
  'models.activate': (r) => mediaResult(desktop.activateModel(r.id, r.kind)),
  // Over the paired link: the gateway's role setter answers only on the desktop itself.
  'models.taskRole': (r) => settled(desktop.setTaskRole(r.task, r.role, r.id)),
  voices: () => mediaResult(desktop.voices()),
  'tools.probe': (r) => probeToolSupport(r.model),
  transcribe: (r) => mediaResult(desktop.transcribe(r.audio)),
  // Content-script-only requests: the worker never acts on them, whoever sends them.
  'agent.end': async () => undefined,
  'agent.show': async () => undefined,
  'autofill.choose': async () => undefined,
  'page.call': async () => undefined,
  'autofill.fill': async () => undefined,
  'autofill.newPassword': async () => undefined,
  'autofill.scan': async () => undefined,
  'autofill.readCard': async () => undefined,
  'inline.showCards': async () => undefined,
  'inline.hideCards': async () => undefined,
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
      // A request that never reached the desktop is a TypeError with the browser's own text.
      error: e instanceof TypeError ? 'Could not reach Off Grid AI Desktop.' : desktopErrorCopy(e)
    })),
  'desktop.unpair': () => desktop.unpair().then(() => true),
  'desktop.settings.get': (r) => desktop.settings(r.section),
  'desktop.settings.watch': (r) => desktop.watchSettings(r.since),
  // Changing Tasks may turn web tasks in this browser on or off: re-check the live link now.
  'desktop.settings.set': (r) =>
    desktop.setSettings(r.section, r.patch).then(
      (value) => {
        void syncBrowserTasks()
        return { ok: true, value }
      },
      (e: unknown) => ({ ok: false, error: desktopErrorCopy(e) })
    ),
  'chats.pull': () => pullChats(),
  'chats.page': (r) => desktop.conversationPage(r.params),
  // Validated and numbered like the synced library, so Edit can branch from Desktop's turn.
  'chats.read': async (r) => {
    const row = await findHistoryConversation((params) => desktop.conversationPage(params), r.id)
    return row && parseConversation(row)
  },
  'chats.selectVersion': async (r) =>
    parseConversation(await desktop.selectConversationVersion(r.id, r.messageId, r.direction)),
  'chats.change': (r) => changeChats(r.change),
  vault: (r) => vaultRequest(r.request),
  'vault.fill': (r) => fillFromVault(r.uuid, r.isTrusted),
  'vault.fillPassword': (r) =>
    fillPassword(r.password, r.isTrusted, { tabId: r.tabId, origin: r.origin }),
  'vault.fillNewLogin': (r) => fillNewLogin(r.isTrusted),
  'vault.site': () => siteInfo(),
  speak: (r) => mediaResult(desktop.speak(r.text, r.voice))
}

export async function handleRequest(req: Request): Promise<unknown> {
  if (
    req.type !== 'desktop.state' &&
    req.type !== 'desktop.pair' &&
    req.type !== 'desktop.unpair'
  ) {
    const state = await desktop.state()
    if (!state.paired || !state.features?.pro) {
      return null
    }
  }
  return (HANDLERS[req.type] as Handler<typeof req.type>)(req as never)
}
