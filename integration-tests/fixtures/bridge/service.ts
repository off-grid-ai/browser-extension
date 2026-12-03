import { conversationPage } from '../desktop/conversation-pages'
import type { DesktopConversation } from '../../../src/shared/desktop/link'
import { chatHandlers } from './chat-handlers'
import { type ChatRequest } from '../../../src/shared/bridge/chat'
// The extension bridge, as pure logic: pairing and the sealed RPC loop. Everything it touches
// (key storage, the native confirm dialog, the chat database, tools, the vault) is injected,
// so this file is unit-tested without Electron. bridge-electron.ts supplies the real ones.
//
// Paired browsers are NOT sync devices. They live in their own store and never count toward
// the Pro device limit; a browser is a client of this desktop, not a peer in the mesh.

import {
  deriveSessionKey,
  exportPublicKey,
  importPublicKey,
  open,
  pairingCode,
  parseEnvelope,
  parsePairRequest,
  parseRpcRequest,
  ReplayGuard,
  requestAad,
  responseAad,
  seal,
  BRIDGE_VERSION,
  type BridgeFeatures,
  type RpcMethod
} from '../../../src/shared/bridge/protocol'
import {
  isSettingsSection,
  parseSettingsPatch,
  type SettingsSection
} from '../../../src/shared/bridge/settings'

export interface PairedBrowser {
  readonly id: string
  readonly name: string
  readonly publicKey: string
  readonly pairedAt: number
}

/** Browsers kept at most. Separate from, and never counted against, the sync device limit. */
export const MAX_BROWSERS = 10

export interface BridgeStore {
  list(): Promise<readonly PairedBrowser[]>
  save(browsers: readonly PairedBrowser[]): Promise<void>
}

export type { BridgeFeatures } from '../../../src/shared/bridge/protocol'

/** What a paired browser sees of a web task it started (desktop task-progress.ts). */
export interface BrowserTaskProgress {
  readonly taskId: string
  readonly status: string
  readonly summary: string
  /** Phase titles in order; empty before the plan is made. */
  readonly plan: readonly string[]
  /** Index into `plan` of the phase in progress, or -1 with no plan. */
  readonly phase: number
  readonly steps: readonly string[]
  readonly action: string
}

export type MediaMethod =
  'models.inventory' | 'models.activate' | 'audio.voices' | 'audio.transcribe' | 'audio.speak'

export interface BridgeData {
  media?(method: MediaMethod, params: Record<string, unknown>): Promise<unknown>
  chat?(request: ChatRequest, browser: PairedBrowser): Promise<unknown>
  features(): BridgeFeatures
  desktopName(): string
  listConversations(): Promise<unknown[]>
  putConversation(conversation: unknown, browser: PairedBrowser): Promise<void>
  deleteConversation(id: string): Promise<void>
  /** Show the version `direction` steps from shown message `messageId`; the conversation after. */
  selectConversationVersion?(id: string, messageId: string, direction: number): Promise<unknown>
  listTools(task?: string): Promise<unknown[]>
  /** `tabId`: the browser's tab a web task should start in (browser-start-tab.ts). */
  runTool(
    name: string,
    args: Record<string, unknown>,
    browser: PairedBrowser,
    tabId?: number
  ): Promise<unknown>
  /** Task progress scoped to the browser and optional task id. */
  latestTask(
    browser: PairedBrowser,
    since: number,
    taskId?: string
  ): Promise<BrowserTaskProgress | null>
  /** Stops a task this browser started (its journey is this browser's). False otherwise. */
  stopTask(browser: PairedBrowser, taskId: string): Promise<boolean>
  setTaskRole(request: {
    task: unknown
    role: unknown
    modelId: unknown
  }): Promise<{ success: boolean; error?: string }>
  /** `kinds`: the item kinds the browser can show, as it sent them. */
  vault(request: unknown, browser: PairedBrowser, kinds?: unknown): Promise<unknown>
  /** One section of the desktop's settings (settings.ts), as its Settings screen shows it. */
  readSettings(section: SettingsSection): Promise<unknown>
  /** Apply an already-validated patch through the desktop's own setters. */
  writeSettings(section: SettingsSection, patch: Record<string, unknown>): Promise<void>
}

export interface BridgeDeps {
  readonly keys: CryptoKeyPair
  readonly store: BridgeStore
  /** Show the code and the browser's name in the desktop's own window. True = approved. */
  confirmPairing(code: string, deviceName: string): Promise<boolean>
  readonly data: BridgeData
  now(): number
  newId(): string
  /** How long settings.watch holds before answering unchanged. The desktop uses 25 s. */
  readonly settingsWatchMs?: number
}

export type BridgeReply = { status: number; body: unknown }

const UNAUTHORIZED: BridgeReply = { status: 401, body: { error: 'unauthorized' } }

const isTaskId = (value: unknown): value is string =>
  typeof value === 'string' && /^[\w-]{1,128}$/.test(value)

type Handler = (params: Record<string, unknown>, browser: PairedBrowser) => Promise<unknown>

export interface BridgeService {
  info(): Promise<BridgeReply>
  pair(raw: unknown): Promise<BridgeReply>
  rpc(raw: unknown): Promise<BridgeReply>
  /** A paired browser and its session key, for the live socket. Null for an unknown device. */
  linkKey(deviceId: string): Promise<{ browser: PairedBrowser; key: CryptoKey } | null>
  /** True the first time a socket hello nonce is seen inside the freshness window. */
  acceptNonce(deviceId: string, nonce: string): boolean
}

/** The desktop's settings version (src/main/settings-version.ts there), for this fixture. */
function createSettingsVersion(timeoutMs: number): {
  changed(): void
  next(since: number | undefined): Promise<number>
} {
  let version = 1
  const waiters = new Set<() => void>()
  return {
    changed() {
      version += 1
      const ready = [...waiters]
      waiters.clear()
      for (const wake of ready) wake()
    },
    next(since) {
      if (since !== version) return Promise.resolve(version)
      return new Promise((resolve) => {
        const wake = (): void => {
          clearTimeout(timer)
          waiters.delete(wake)
          resolve(version)
        }
        const timer = setTimeout(wake, timeoutMs)
        waiters.add(wake)
      })
    }
  }
}

export function createBridgeService(deps: BridgeDeps): BridgeService {
  const replay = new ReplayGuard()
  const settingsVersion = createSettingsVersion(deps.settingsWatchMs ?? 25_000)
  const sessionKeys = new Map<string, Promise<CryptoKey>>()
  let pairing = false

  const sessionKey = (browser: PairedBrowser): Promise<CryptoKey> => {
    const cached = sessionKeys.get(browser.id)
    if (cached) {
      return cached
    }
    const derived = (async () => {
      const peer = await importPublicKey(browser.publicKey)
      if (!peer) {
        throw new Error('stored key invalid')
      }
      return deriveSessionKey(deps.keys.privateKey, peer, browser.id)
    })()
    sessionKeys.set(browser.id, derived)
    return derived
  }

  const requireFeature = (feature: keyof BridgeFeatures): void => {
    const features = deps.data.features()
    if (features[feature]) {
      return
    }
    const proOnly = feature === 'vault' || feature === 'tools'
    throw new Error(proOnly && !features.pro ? 'pro_required' : `${feature}_unavailable`)
  }

  const demoRewrites = new Map<string, string>()
  const handlers: Record<RpcMethod, Handler> = {
    ...chatHandlers(deps.data.chat),
    'models.inventory': async (p) => deps.data.media?.('models.inventory', p),
    'models.activate': async (p) => deps.data.media?.('models.activate', p),
    'audio.voices': async (p) => deps.data.media?.('audio.voices', p),
    'audio.transcribe': async (p) => deps.data.media?.('audio.transcribe', p),
    'audio.speak': async (p) => deps.data.media?.('audio.speak', p),
    // Scribe answers from the desktop's /v1/writing/*; this stub desktop has no writing model.
    writing: async (p) => {
      const request = (p.request ?? {}) as { op?: unknown; text?: unknown; id?: unknown }
      const op = request.op
      if (op === 'rewrite') {
        throw new Error('no-model')
      }
      // A demo rewrite, streamed in one read: the text with "teh" fixed. Demo data only.
      if (op === 'rewriteStart') {
        const id = `demo-${demoRewrites.size + 1}`
        demoRewrites.set(id, String(request.text ?? '').replace(/\bteh\b/g, 'the'))
        return { id }
      }
      if (op === 'rewriteRead') {
        const text = demoRewrites.get(String(request.id)) ?? ''
        return { text, length: text.length, done: true }
      }
      if (op === 'rewriteCancel') {
        return { cancelled: true }
      }
      // A demo review: "teh" flagged, and the writing standard's signals. Demo data only.
      if (op === 'review') {
        const text = String(request.text ?? '')
        const at = text.search(/\bteh\b/)
        const issues =
          at < 0
            ? []
            : [
                {
                  span: [at, at + 3],
                  category: 'spelling',
                  severity: 'warning',
                  message: 'Possible spelling mistake',
                  replacements: ['the'],
                  source: 'rules',
                  ruleId: 'spelling'
                }
              ]
        const we = (text.match(/\b(?:we|our|us|I)\b/gi) ?? []).length
        const you = (text.match(/\b(?:you|your)\b/gi) ?? []).length
        // As shared does: no meter under 40 words or when the text never says "you".
        const words = text.split(/\s+/).filter(Boolean).length
        const meter = words >= 40 && you > 0
        return {
          issues,
          language: 'en',
          score: issues.length ? 86 : 100,
          grammarModel: { state: 'absent' },
          signals: {
            youWe: meter
              ? { you, we, ratio: we ? you / we : null, target: 2, meetsTarget: you >= 2 * we }
              : null,
            wallOfText: []
          }
        }
      }
      const replies: Record<string, unknown> = {
        tone: { tone: null },
        feedback: { learned: null },
        dictionary: { words: [] }
      }
      return (
        replies[op as string] ?? { issues: [], language: 'en', grammarModel: { state: 'absent' } }
      )
    },
    state: async (_p, browser) => ({
      desktopName: deps.data.desktopName(),
      deviceName: browser.name,
      features: deps.data.features()
    }),
    'conversations.list': async (p) => {
      const rows = (await deps.data.listConversations()) as DesktopConversation[]
      return Object.keys(p).length ? conversationPage(rows, p) : rows
    },
    'conversations.search': async (p) => {
      if (typeof p.query !== 'string') throw new Error('invalid')
      return conversationPage((await deps.data.listConversations()) as DesktopConversation[], p)
    },
    'conversations.put': async (p, browser) => {
      await deps.data.putConversation(p.conversation, browser)
      return true
    },
    'conversations.selectVersion': async (p) => {
      if (
        typeof p.id !== 'string' ||
        !p.id ||
        typeof p.messageId !== 'string' ||
        !p.messageId ||
        (p.direction !== 1 && p.direction !== -1)
      ) {
        throw new Error('invalid')
      }
      if (!deps.data.selectConversationVersion) throw new Error('chats_unavailable')
      return deps.data.selectConversationVersion(p.id, p.messageId, p.direction)
    },
    'conversations.delete': async (p) => {
      if (typeof p.id !== 'string' || !p.id) {
        throw new Error('invalid')
      }
      await deps.data.deleteConversation(p.id)
      return true
    },
    'tools.list': async (p) => {
      if (p.task !== undefined && (typeof p.task !== 'string' || p.task.length > 32_000)) {
        throw new Error('invalid')
      }
      return deps.data.listTools(typeof p.task === 'string' ? p.task : undefined)
    },
    'tools.run': async (p, browser) => {
      if (typeof p.name !== 'string' || typeof p.args !== 'object' || p.args === null) {
        throw new Error('invalid')
      }
      const tabId = p.tabId
      if (tabId !== undefined && !(Number.isSafeInteger(tabId) && Number(tabId) >= 0)) {
        throw new Error('invalid')
      }
      // What tools.list offers, this runs. A tool turned off since the browser listed it
      // never runs; Pro access is checked for every protected request below.
      const name = p.name
      const listed = (await deps.data.listTools()).some(
        (tool) => (tool as { name?: unknown }).name === name
      )
      if (!listed) {
        requireFeature('tools')
        throw new Error('tool_unavailable')
      }
      return deps.data.runTool(
        p.name,
        p.args as Record<string, unknown>,
        browser,
        tabId === undefined ? undefined : Number(tabId)
      )
    },
    'tasks.latest': async (p, browser) => {
      requireFeature('tools')
      if (typeof p.since !== 'number' || !Number.isFinite(p.since)) {
        throw new Error('invalid')
      }
      if (p.taskId !== undefined && !isTaskId(p.taskId)) {
        throw new Error('invalid')
      }
      return deps.data.latestTask(browser, p.since, p.taskId)
    },
    'tasks.stop': async (p, browser) => {
      // A browser can still stop its own task after Pro access ends.
      if (!isTaskId(p.taskId)) {
        throw new Error('invalid')
      }
      return deps.data.stopTask(browser, p.taskId)
    },
    // As Desktop answers: a platform or null is heard; anything else is refused.
    'meeting.presence': async (p) => {
      if (p.platform !== null && !['meet', 'teams', 'zoom'].includes(String(p.platform))) {
        throw new Error('invalid')
      }
      return true
    },
    'models.setTaskRole': async (p) => {
      const result = await deps.data.setTaskRole({ task: p.task, role: p.role, modelId: p.modelId })
      if (!result.success) {
        throw new Error(result.error ?? 'invalid')
      }
      return result
    },
    vault: async (p, browser) => {
      requireFeature('vault')
      return deps.data.vault(p.request, browser, p.kinds)
    },
    'settings.get': async (p) => {
      if (!isSettingsSection(p.section)) {
        throw new Error('invalid')
      }
      return deps.data.readSettings(p.section)
    },
    'settings.set': async (p) => {
      const patch = isSettingsSection(p.section) ? parseSettingsPatch(p.section, p.patch) : null
      if (!patch || !isSettingsSection(p.section)) {
        throw new Error('invalid')
      }
      await deps.data.writeSettings(p.section, patch)
      settingsVersion.changed()
      return deps.data.readSettings(p.section)
    },
    // As the desktop: answered at once when stale, else held until a change or the timeout.
    'settings.watch': async (p) => ({
      version: await settingsVersion.next(typeof p.since === 'number' ? p.since : undefined)
    }),
    unpair: async (_p, browser) => {
      await deps.data.chat?.({ action: 'disconnect' }, browser).catch(() => undefined)
      const all = await deps.store.list()
      await deps.store.save(all.filter((b) => b.id !== browser.id))
      sessionKeys.delete(browser.id)
      return true
    }
  }

  return {
    /** Unauthenticated: the desktop's public key and protocol version. Nothing private. */
    async info(): Promise<BridgeReply> {
      return {
        status: 200,
        body: { v: BRIDGE_VERSION, publicKey: await exportPublicKey(deps.keys.publicKey) }
      }
    },

    async pair(raw: unknown): Promise<BridgeReply> {
      const request = parsePairRequest(raw)
      if (!request || !(await importPublicKey(request.publicKey))) {
        return { status: 400, body: { error: 'invalid' } }
      }
      // One prompt at a time: a page or process cannot stack dialogs on the user.
      if (pairing) {
        return { status: 409, body: { error: 'busy' } }
      }
      pairing = true
      try {
        const code = await pairingCode(
          request.publicKey,
          await exportPublicKey(deps.keys.publicKey)
        )
        if (!(await deps.confirmPairing(code, request.deviceName))) {
          return { status: 403, body: { error: 'declined' } }
        }
        const existing = (await deps.store.list()).filter((b) => b.publicKey !== request.publicKey)
        const browser: PairedBrowser = {
          id: deps.newId(),
          name: request.deviceName,
          publicKey: request.publicKey,
          pairedAt: deps.now()
        }
        await deps.store.save([browser, ...existing].slice(0, MAX_BROWSERS))
        return { status: 200, body: { deviceId: browser.id } }
      } finally {
        pairing = false
      }
    },

    async rpc(raw: unknown): Promise<BridgeReply> {
      const envelope = parseEnvelope(raw)
      if (!envelope) {
        return UNAUTHORIZED
      }
      const browser = (await deps.store.list()).find((b) => b.id === envelope.d)
      if (!browser) {
        return UNAUTHORIZED
      }
      const key = await sessionKey(browser)
      const request = parseRpcRequest(await open(key, requestAad(browser.id), envelope), deps.now())
      // Wrong key, tampered, stale or replayed all look the same from outside.
      if (!request || !replay.accept(`${browser.id}:${request.id}`, deps.now())) {
        return UNAUTHORIZED
      }
      let reply: unknown
      try {
        // Pairing, access status and cleanup remain available without Pro.
        if (
          !['state', 'unpair', 'tasks.stop', 'chat.stop'].includes(request.method) &&
          !deps.data.features().pro
        ) {
          throw new Error('pro_required')
        }
        reply = {
          id: request.id,
          ok: true,
          result: await handlers[request.method](request.params, browser)
        }
      } catch (error) {
        // Error text only: no stack, no argument echo.
        reply = {
          id: request.id,
          ok: false,
          error: error instanceof Error ? error.message : 'failed'
        }
      }
      return { status: 200, body: await seal(key, responseAad(browser.id, request.id), reply) }
    },

    async linkKey(deviceId: string) {
      const browser = (await deps.store.list()).find((b) => b.id === deviceId)
      return browser && deps.data.features().pro
        ? { browser, key: await sessionKey(browser) }
        : null
    },

    acceptNonce(deviceId: string, nonce: string): boolean {
      return replay.accept(`${deviceId}:hello:${nonce}`, deps.now())
    }
  }
}
