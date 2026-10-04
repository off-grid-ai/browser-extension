// The desktop link: the one interface every caller uses to reach Off Grid AI Desktop.
//
// Today the only implementation is the stub (stub-link.ts), which behaves like OGAD in
// memory plus injected storage. When OGAD's loopback WebSocket sync lands
// (docs/SYNC_BRIDGE.md), a sync-backed implementation replaces it behind this same
// interface: vault calls map onto `rpc/vault.*`, conversations onto `conversation` entities,
// tools onto the synced catalog plus `task_launch`/`task_run`. Callers must never branch on
// `mode`; it exists so the UI can label the stub honestly.

import type { PersistedTurn } from '../chat/persisted'
import type { VaultRequest, VaultResponse } from '../vault/protocol'

export type { VaultRequest, VaultResponse }

export type LinkMode = 'stub' | 'sync'

export type LinkState = {
  readonly mode: LinkMode
  readonly paired: boolean
  /** How the desktop lists this browser on its Devices screen, e.g. "Chrome on this Mac". */
  readonly deviceName: string
  readonly desktopName: string
}

export type ToolSource = 'native' | 'connector'

export interface DesktopTool {
  readonly name: string
  readonly description: string
  /** JSON schema for the arguments, OpenAI tool format. */
  readonly parameters: Record<string, unknown>
  readonly source: ToolSource
  /** Connector display name, present only when `source` is 'connector'. */
  readonly connector?: string
}

export type ToolRun = { ok: true; output: string } | { ok: false; output: string }

export const CONVERSATION_ORIGINS = ['browser', 'desktop', 'mobile'] as const
export type ConversationOrigin = (typeof CONVERSATION_ORIGINS)[number]

export interface DesktopConversation {
  readonly id: string
  readonly title: string
  readonly createdAt: number
  readonly updatedAt: number
  /** The device the conversation started on. Fixed for its lifetime. */
  readonly origin: ConversationOrigin
  readonly turns: readonly PersistedTurn[]
}

export interface DesktopLink {
  state(): Promise<LinkState>
  /** Start pairing. The returned six-word code is shown in the extension and approved in OGAD. */
  pair(): Promise<{ code: string }>
  /** One vault request, answered exactly as src/shared/vault/protocol.ts specifies. */
  vault(request: VaultRequest): Promise<VaultResponse>
  /** Newest first. Empty when not paired. */
  listConversations(): Promise<DesktopConversation[]>
  /** Rejects with DesktopLinkError when not paired or the conversation is malformed. */
  putConversation(c: DesktopConversation): Promise<void>
  /** Rejects with DesktopLinkError when not paired. Deleting an unknown id is a no-op. */
  deleteConversation(id: string): Promise<void>
  /** The desktop's native tools plus the user's connectors. Empty when not paired. */
  tools(): Promise<DesktopTool[]>
  runTool(name: string, args: Record<string, unknown>): Promise<ToolRun>
}

/** Persistence the link is given. The shell wraps browser.storage.local; tests use memory. */
export interface KeyValueStore {
  get(key: string): Promise<unknown>
  set(key: string, value: unknown): Promise<void>
}

export type DesktopLinkErrorCode = 'not_paired' | 'invalid'

/** Rejection reason for link calls. Carries no conversation content, so it is safe to log. */
export class DesktopLinkError extends Error {
  readonly code: DesktopLinkErrorCode
  constructor(code: DesktopLinkErrorCode, message: string) {
    super(message)
    this.name = 'DesktopLinkError'
    this.code = code
  }
}
