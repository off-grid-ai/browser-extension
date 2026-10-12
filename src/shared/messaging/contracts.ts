import { parseHistoryParams, type HistoryParams } from '../chat/history'
// The typed runtime-message contract between the three MV3 contexts.
//
// This exists because `runtime.sendMessage` is untyped `any` on both ends, and the content
// script's messages arrive from a context the host page can influence. Every inbound
// message is validated here before the worker acts on it — an unvalidated switch on
// `msg.type` is how an extension turns a page into a network capability.

import { isSettingsSection, parseSettingsPatch, type SettingsSection } from '../bridge/settings'
import { IN_PAGE_TOOLS, type InPageTool } from '../agent/aria'
import type { Model } from '../gateway/client'
import type { ClassifiedError } from '../gateway/errors'
import type { GatewayResult } from '../gateway/call'
import type { ModelInventory } from '../gateway/models'
import { sanitizePatch, type LlmSettings, type SettingsPatch } from '../gateway/settings'
import { isAudioDataUrl, MAX_SPEECH_CHARS, MODEL_TABS, type CatalogKind } from '../capabilities'
import { parseToolCall, type AgentAction } from '../agent/tools'
import { parseRequest as parseVaultRequest, type VaultRequest } from '../vault/protocol'
import { parseItem } from '../vault/items'
import { parseLibraryChange, type LibraryChange } from '../desktop/chat-sync'
import type { ChangeOutcome } from '../desktop/link'
import type { VaultItem } from '../vault/types'
import {
  parseNewPassword,
  parsePasswordFill,
  type NewPasswordRequest,
  type PasswordFillRequest
} from '../autofill/requests'

export const MESSAGE_SOURCE = 'offgrid' as const

// Re-exported so UI contexts can type a reply WITHOUT importing src/shared/gateway/**.
// That import is blocked by eslint and by the import graph, and deliberately so: the rule
// is about runtime capability, but routing the types through the messaging contract is
// the honest fix rather than an exemption. The popup's dependency really is "the message
// contract", not "the gateway client" — it just happens to need the shapes the worker
// sends back.
export type {
  Model,
  ClassifiedError,
  GatewayResult,
  CatalogKind,
  ModelInventory,
  LlmSettings,
  SettingsPatch
}

/** What the worker returns for a `probe` request. */
export type ProbeResult =
  | { readonly reachable: true; readonly models: Model[] }
  | { readonly reachable: false; readonly error: ClassifiedError }

// One-shot request/response only. Streaming chat does NOT live here — it needs a
// long-lived channel, and lives in ./port.ts. Keeping the two apart means neither
// validator has to reason about the other's frames.
export type Request =
  /** Is the gateway up, and what models are installed? */
  | { readonly type: 'probe' }
  | { readonly type: 'listModels' }
  /** Extract readable text from the active tab. Requires an activeTab grant. */
  | { readonly type: 'pageText' }
  /** Screenshot the visible area of the active tab. Requires an activeTab grant. */
  | { readonly type: 'capture' }
  // Models screen.
  | { readonly type: 'models.inventory' }
  | { readonly type: 'models.activate'; readonly id: string; readonly kind: CatalogKind }
  | {
      readonly type: 'models.taskRole'
      readonly task: 'computer_use' | 'web_use'
      readonly role: 'decision' | 'grounding'
      readonly id: string
    }
  // Settings.
  | { readonly type: 'settings.get' }
  | { readonly type: 'settings.update'; readonly patch: SettingsPatch }
  | { readonly type: 'voices' }
  // Agent hands, worker -> content script only.
  | { readonly type: 'agent.snapshot' }
  | { readonly type: 'agent.act'; readonly action: AgentAction }
  /** The run is over: the agent's pointer leaves the page. */
  | { readonly type: 'agent.end' }
  /** A page loaded in a tab a run is working in: the working bar shows again. */
  | { readonly type: 'agent.show' }
  /** A desktop web task's in-page Playwright tool (Firefox), worker -> content script only. */
  | {
      readonly type: 'page.call'
      readonly tool: InPageTool
      readonly args: Record<string, unknown>
    }
  // The desktop link: pairing state and pairing.
  | { readonly type: 'desktop.state' }
  | { readonly type: 'desktop.pair' }
  /** One section of the desktop's settings (shared/bridge/settings.ts), over the paired link. */
  | { readonly type: 'desktop.settings.get'; readonly section: SettingsSection }
  | {
      readonly type: 'desktop.settings.set'
      readonly section: SettingsSection
      readonly patch: Record<string, unknown>
    }
  /** Pull the desktop's conversations and merge them into the local library. */
  | { readonly type: 'chats.pull' }
  | { readonly type: 'chats.page'; readonly params: HistoryParams }
  | { readonly type: 'chats.read'; readonly id: string }
  /** One change to the chat library, applied by the worker to the latest stored library. */
  | { readonly type: 'chats.change'; readonly change: LibraryChange }
  // Vault: any vault protocol request, answered by the desktop link.
  | { readonly type: 'vault'; readonly request: VaultRequest }
  /** Fill a saved item into the active tab. `isTrusted` is the click's, from extension UI. */
  | { readonly type: 'vault.fill'; readonly uuid: string; readonly isTrusted: boolean }
  /** Fill a generated password into the active tab's sign-up form. */
  | PasswordFillRequest
  /**
   * Generate a password in the vault, fill the active tab's sign-up form with it, and save the
   * login: one click, so a task waiting on a new password needs only the user's approval.
   */
  | { readonly type: 'vault.fillNewLogin'; readonly isTrusted: boolean }
  /** The active tab's origin and its fillable forms, for "on this site". */
  | { readonly type: 'vault.site' }
  // Autofill hands, worker -> content script only.
  | {
      readonly type: 'autofill.fill'
      readonly item: VaultItem
      readonly totp?: string
      readonly isTrusted: boolean
      /** The origin the desktop released the item for; the page must still be that origin. */
      readonly origin: string
      /** Picked from the in-field list: fill only the focused field's form. */
      readonly inField?: true
    }
  | NewPasswordRequest
  | { readonly type: 'autofill.scan' }
  /** Does this chat model call tools? Probed once per model and cached. */
  | { readonly type: 'tools.probe'; readonly model: string }
  // Voice in, voice out.
  | { readonly type: 'transcribe'; readonly audio: string }
  | { readonly type: 'speak'; readonly text: string; readonly voice?: string }

/** The requests that act on an element, which the agent's pointer goes to first. */
export type ContentPointerRequest = Extract<Request, { type: 'agent.act' | 'page.call' }>

/** Result of a `pageText` request. */
export type PageTextResult =
  | {
      readonly ok: true
      readonly title: string
      readonly url: string
      readonly text: string
      readonly truncated: boolean
    }
  | { readonly ok: false; readonly reason: string; readonly needsAccess?: true }

/** Result of a `capture` request. */
export type CaptureResult =
  | { readonly ok: true; readonly dataUrl: string; readonly bytes: number }
  | { readonly ok: false; readonly reason: string; readonly needsAccess?: true }

export interface Envelope<T> {
  readonly source: typeof MESSAGE_SOURCE
  readonly payload: T
}

export function envelope<T>(payload: T): Envelope<T> {
  return { source: MESSAGE_SOURCE, payload }
}

const BARE_TYPES = new Set([
  'probe',
  'listModels',
  'pageText',
  'capture',
  'models.inventory',
  'settings.get',
  'voices',
  'agent.snapshot',
  'agent.end',
  'agent.show',
  'vault.site',
  'desktop.state',
  'desktop.pair',
  'chats.pull',
  'autofill.scan'
])

type Fields = Record<string, unknown>

const isId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 512

/** Settings fields a patch may carry, and the primitive type each must be. */
/**
 * A Text tab patch, through the one validator the gateway client also uses (sanitizePatch):
 * a field it knows, of the right type, in range. A second list here went stale and dropped the
 * newer controls. Own keys only, so nothing inherited is read.
 */
function parsePatch(raw: unknown): SettingsPatch | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null
  }
  return sanitizePatch(Object.fromEntries(Object.entries(raw)) as SettingsPatch)
}

/** Validators for the requests that carry fields. Each rebuilds the value it accepts. */
const WITH_FIELDS: Record<string, (p: Fields) => Request | null> = {
  'models.activate': (p) =>
    isId(p.id) && (MODEL_TABS as readonly unknown[]).includes(p.kind)
      ? { type: 'models.activate', id: p.id, kind: p.kind as CatalogKind }
      : null,
  'models.taskRole': (p) =>
    (p.task === 'computer_use' || p.task === 'web_use') &&
    (p.role === 'decision' || p.role === 'grounding') &&
    isId(p.id)
      ? { type: 'models.taskRole', task: p.task, role: p.role, id: p.id }
      : null,
  'desktop.settings.get': (p) =>
    isSettingsSection(p.section) ? { type: 'desktop.settings.get', section: p.section } : null,
  'desktop.settings.set': (p) => {
    const patch = isSettingsSection(p.section) ? parseSettingsPatch(p.section, p.patch) : null
    return patch && isSettingsSection(p.section)
      ? { type: 'desktop.settings.set', section: p.section, patch }
      : null
  },
  'settings.update': (p) => {
    const patch = parsePatch(p.patch)
    return patch ? { type: 'settings.update', patch } : null
  },
  // Re-validated with the same parser the worker applied to the model's call, so the content
  // script never acts on an action the worker would have refused.
  'page.call': (p) =>
    (IN_PAGE_TOOLS as readonly unknown[]).includes(p.tool) &&
    typeof p.args === 'object' &&
    p.args !== null &&
    !Array.isArray(p.args)
      ? { type: 'page.call', tool: p.tool as InPageTool, args: p.args as Record<string, unknown> }
      : null,
  'agent.act': (p) => {
    const action = p.action as { tool?: unknown } | null
    if (typeof action !== 'object' || action === null) {
      return null
    }
    const parsed = parseToolCall(action.tool, action)
    return parsed.ok ? { type: 'agent.act', action: parsed.action } : null
  },
  'chats.page': (p) => {
    const params =
      typeof p.params === 'object' && p.params !== null
        ? parseHistoryParams(p.params as Fields)
        : null
    return params ? { type: 'chats.page', params } : null
  },
  'chats.read': (p) => (isId(p.id) ? { type: 'chats.read', id: p.id } : null),
  'chats.change': (p) => {
    const change = parseLibraryChange(p.change)
    return change ? { type: 'chats.change', change } : null
  },
  vault: (p) => {
    const request = parseVaultRequest(p.request)
    return request ? { type: 'vault', request } : null
  },
  'vault.fill': (p) =>
    isId(p.uuid) && typeof p.isTrusted === 'boolean'
      ? { type: 'vault.fill', uuid: p.uuid, isTrusted: p.isTrusted }
      : null,
  'vault.fillPassword': parsePasswordFill,
  'vault.fillNewLogin': (p) =>
    typeof p.isTrusted === 'boolean'
      ? { type: 'vault.fillNewLogin', isTrusted: p.isTrusted }
      : null,
  'autofill.fill': (p) => {
    const item = parseItem(p.item)
    if (!item || typeof p.isTrusted !== 'boolean' || typeof p.origin !== 'string' || !p.origin) {
      return null
    }
    const totp = typeof p.totp === 'string' && /^\d{6,8}$/.test(p.totp) ? p.totp : undefined
    return {
      type: 'autofill.fill',
      item,
      isTrusted: p.isTrusted,
      origin: p.origin,
      ...(totp ? { totp } : {}),
      ...(p.inField === true ? { inField: true as const } : {})
    }
  },
  'autofill.newPassword': parseNewPassword,
  'tools.probe': (p) => (isId(p.model) ? { type: 'tools.probe', model: p.model } : null),
  transcribe: (p) =>
    typeof p.audio === 'string' && isAudioDataUrl(p.audio)
      ? { type: 'transcribe', audio: p.audio }
      : null,
  speak: (p) => {
    if (typeof p.text !== 'string' || !p.text.trim() || p.text.length > MAX_SPEECH_CHARS * 4) {
      return null
    }
    if (p.voice !== undefined && !isId(p.voice)) {
      return null
    }
    return { type: 'speak', text: p.text, ...(isId(p.voice) ? { voice: p.voice } : {}) }
  }
}

/**
 * Validate an inbound message. Returns null for anything that is not ours or not
 * well-formed — the caller ignores it rather than throwing, because other extensions and
 * the page itself can put arbitrary objects on this channel.
 */
export function parseRequest(raw: unknown): Request | null {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }
  const env = raw as { source?: unknown; payload?: unknown }
  if (env.source !== MESSAGE_SOURCE) {
    return null
  }

  const payload = env.payload
  if (typeof payload !== 'object' || payload === null) {
    return null
  }

  const p = payload as Fields
  const type = p.type
  if (typeof type !== 'string') {
    return null
  }
  // Returning a value rebuilt from verified fields rather than the caller's object means no
  // attacker-supplied extra properties ride along into the worker.
  if (BARE_TYPES.has(type)) {
    return { type } as Request
  }
  return Object.hasOwn(WITH_FIELDS, type) ? (WITH_FIELDS[type]?.(p) ?? null) : null
}

/** Typed replies for the requests above, so the UI does not re-declare them. */
export type SpeakResult = GatewayResult<string>
export type TranscribeResult = GatewayResult<string>
export type InventoryResult = GatewayResult<ModelInventory>
export type SettingsResult = GatewayResult<LlmSettings>
export type VoicesResult = GatewayResult<string[]>
export type ActionResult = GatewayResult<true>
/** A task role change on the paired desktop: done, or the desktop's reason it was not. */
export type TaskRoleResult = ChangeOutcome
export type ToolProbeResult = 'yes' | 'no' | 'unknown'
export type { VaultRequest, VaultItem }
export type FillResult =
  { readonly ok: true; readonly filled: number } | { readonly ok: false; readonly reason: string }
export interface SiteInfo {
  readonly origin: string | null
  readonly forms: readonly string[]
}
