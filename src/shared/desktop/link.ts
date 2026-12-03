import type { MeetingPlatform } from '../meeting/live-call'
import type { ModelsInventoryResponse, ModelKind } from '../bridge/media-protocol'
import type { HistoryParams } from '../chat/history'
import type { BridgeFeatures } from '../bridge/protocol'
import type { ChatStart, ChatRead } from '../bridge/chat'
import type { TaskControlIntent, TaskGuidanceResult } from '../agent/task-view'
// The desktop link: the one interface every caller uses to reach Off Grid AI Desktop.
//
// Two implementations: bridge-link.ts, the real one, a private end-to-end sealed link to the
// desktop's extension bridge (shared/bridge/protocol.ts); and stub-link.ts, a demo desktop for
// development and e2e. Callers must never branch on `mode`; it exists so the UI can label a
// stub honestly and explain an unavailable desktop.

import type { PersistedTurn } from '../chat/persisted'
import type { PairingEnd } from './pairing-end'
import type { VaultRequest, VaultResponse } from '../vault/protocol'
import type { SettingsBySection, SettingsSection } from '../bridge/settings'

export type { VaultRequest, VaultResponse }

export type LinkMode = 'stub' | 'sync' | 'unavailable'

export type LinkFeatures = BridgeFeatures

export type LinkState = {
  readonly mode: LinkMode
  /** True when the answer is definitive enough to replace the panel's last confirmed view. */
  readonly definitive: boolean
  readonly paired: boolean
  /** How the desktop lists this browser, e.g. "Chrome on this Mac". */
  readonly deviceName: string
  readonly desktopName: string
  /** Present once paired. */
  readonly features?: LinkFeatures
  /** This browser holds a pairing the desktop no longer accepts: it was removed there. */
  readonly removed?: boolean
  /** While a pairing waits for the user to confirm on the desktop, or how it ended. */
  readonly pairing?: 'waiting' | PairingEnd
}

export type ToolSource = 'native' | 'connector'

/** A desktop task's state as the desktop reports it: running, waiting, done, failed, stopped. */
/** A desktop task this browser started, as tasks.latest reports it (task-state.ts). */
export interface DesktopTaskState {
  readonly taskId: string
  readonly status: string
  readonly summary: string
  /** Phase titles in order; empty before the plan is made (or from an older desktop). */
  readonly plan: readonly string[]
  /** Index into `plan` of the phase in progress, or -1. */
  readonly phase: number
  /** The last few steps, newest last. */
  readonly steps: readonly string[]
  /** What it is doing right now. */
  readonly action: string
}

export interface DesktopTool {
  readonly name: string
  readonly description: string
  /** JSON schema for the arguments, OpenAI tool format. */
  readonly parameters: Record<string, unknown>
  readonly source: ToolSource
  /** Connector display name, present only when `source` is 'connector'. */
  readonly connector?: string
}

/** `taskId`: the task a web_use run started, when the desktop reports it. */
export type ToolRun = { ok: true; output: string; taskId?: string } | { ok: false; output: string }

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
  /** Desktop's count of every stored turn. `turns` is its latest window. */
  readonly turnCount?: number
}

export interface DesktopLink {
  modelInventory(): Promise<ModelsInventoryResponse>
  activateModel(id: string, kind: ModelKind): Promise<true>
  voices(): Promise<string[]>
  transcribe(audioDataUrl: string): Promise<string>
  speak(text: string, voice?: string): Promise<string>
  startChat(input: ChatStart): Promise<ChatRead>
  readChat(runId: string, cursor: number): Promise<ChatRead>
  stopChat(runId: string): Promise<boolean>
  /** Pause, Continue, Resume, Take Over or Stop the task this run started. */
  controlChat(runId: string, intent: TaskControlIntent): Promise<boolean>
  /** Guidance for the task this run started: a detail or a correction, used once. */
  guideChat(runId: string, text: string): Promise<TaskGuidanceResult>
  state(): Promise<LinkState>
  /** Start pairing. The returned six-word code is shown in the extension and approved in OGAD. */
  pair(): Promise<{ code: string }>
  /** End this browser's pairing: tells the desktop when it answers, and always forgets it here. */
  unpair(): Promise<void>
  /** One vault request, answered exactly as src/shared/vault/protocol.ts specifies. */
  vault(request: VaultRequest): Promise<VaultResponse>
  /** Newest first. Empty when not paired. */
  conversationPage(params: HistoryParams): Promise<unknown>
  listConversations(): Promise<DesktopConversation[]>
  /** Rejects with DesktopLinkError when not paired, the conversation is malformed, or the
   *  desktop refuses an edit to history it has moved on from ('conflict'). */
  putConversation(c: DesktopConversation): Promise<void>
  /** Rejects with DesktopLinkError when not paired. Deleting an unknown id is a no-op. */
  deleteConversation(id: string): Promise<void>
  /** Show the version `direction` steps from shown turn `messageId`; the conversation after. */
  selectConversationVersion(id: string, messageId: string, direction: 1 | -1): Promise<unknown>
  /** The desktop's native tools plus the user's connectors. Empty when not paired. */
  tools(task?: string): Promise<DesktopTool[]>
  /** `tabId`: for web_use, the chat's tab the task should work in (shared/bridge/start-tab.ts). */
  runTool(name: string, args: Record<string, unknown>, tabId?: number): Promise<ToolRun>
  /** This browser's latest desktop task started at or after `since` (ms); null when none yet. */
  /** With `taskId`, that task only: a chat follows its own task, not another chat's newer one. */
  latestTask(since: number, taskId?: string): Promise<DesktopTaskState | null>
  /** Stops a task this browser started. False when it could not. */
  stopTask(taskId: string): Promise<boolean>
  /** Tells Desktop a call is live in this browser (its platform) or ended (null). False when Desktop did not hear it. */
  reportMeeting(platform: MeetingPlatform | null): Promise<boolean>
  /**
   * Give a model a Web Use or Computer Use role, over the paired link (the gateway's role setter
   * is local to the desktop). Rejects with the desktop's reason when it refuses.
   */
  setTaskRole(task: TaskRoleTask, role: TaskRoleKind, modelId: string): Promise<void>
  /** One section of the desktop's settings. Null when not paired or the desktop is away. */
  settings<S extends SettingsSection>(section: S): Promise<SettingsBySection[S] | null>
  /** Change it; resolves to the section as the desktop saved it. Rejects with its reason. */
  setSettings<S extends SettingsSection>(
    section: S,
    patch: Record<string, unknown>
  ): Promise<SettingsBySection[S]>
  /**
   * The desktop's settings version once it differs from `since`: held open until something a
   * Settings screen shows changes. Null when not paired, the desktop is away, or it does not
   * announce `settingsWatch` (an older desktop refuses the method as unauthorized).
   */
  watchSettings(since?: number): Promise<number | null>
  /**
   * One Scribe call over the paired, sealed link: the bridge's `writing` method with
   * `{ request: { op, ...params } }`, the same bodies as /v1/writing/*.
   * Resolves to the raw answer, which shared/writing/desktop-calls.ts checks. Rejects with
   * DesktopLinkError when not paired and DesktopRequestError with the desktop's code.
   */
  writing(op: WritingMethod, params: Record<string, unknown>): Promise<unknown>
}

export type WritingMethod =
  | 'grammar'
  | 'rewrite'
  | 'rewriteStart'
  | 'rewriteRead'
  | 'rewriteCancel'
  | 'warm'
  | 'tone'
  | 'review'
  | 'feedback'
  | 'dictionary'

/** Persistence the link is given. The shell wraps browser.storage.local; tests use memory. */
export interface KeyValueStore {
  get(key: string): Promise<unknown>
  set(key: string, value: unknown): Promise<void>
}

export type TaskRoleTask = 'computer_use' | 'web_use'
export type TaskRoleKind = 'decision' | 'grounding'

/** A desktop change as the panel reads it: done, or the reason it was not. */
export type ChangeOutcome = { readonly ok: true } | { readonly ok: false; readonly error: string }

export async function settled(change: Promise<unknown>): Promise<ChangeOutcome> {
  try {
    await change
    return { ok: true }
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error && error.message ? error.message : 'The desktop did not change it.'
    }
  }
}

/** `conflict`: the desktop refused a chat whose history it has moved on from. */
export type DesktopLinkErrorCode = 'not_paired' | 'invalid' | 'conflict'

/** True when a put was refused because the desktop's copy has moved on from this edit. */
export function isConflict(error: unknown): boolean {
  return error instanceof DesktopLinkError && error.code === 'conflict'
}

/** Rejection reason for link calls. Carries no conversation content, so it is safe to log. */
export class DesktopLinkError extends Error {
  readonly code: DesktopLinkErrorCode
  constructor(code: DesktopLinkErrorCode, message: string) {
    super(message)
    this.name = 'DesktopLinkError'
    this.code = code
  }
}

/** A verified rejection from Desktop, distinct from an uncertain transport failure. */
export class DesktopRequestError extends Error {
  readonly code: string
  constructor(code: string, message = code) {
    super(message)
    this.code = code
  }
}
