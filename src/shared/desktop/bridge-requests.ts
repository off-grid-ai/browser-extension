import { mediaLink } from './media-link'
import { desktopErrorCopy, Unauthorized } from './desktop-errors'
import { parseTaskState } from './task-state'
import { parseTool } from './wire'
import { parseResponse, type VaultRequest, type VaultResponse } from '../vault/protocol'
import { ENTRY_KINDS } from '../vault/types'
import type { SettingsBySection, SettingsSection } from '../bridge/settings'
import type { RpcMethod } from '../bridge/protocol'
import { parseConversation } from './merge'
import {
  DesktopLinkError,
  type DesktopConversation,
  type DesktopLink,
  type DesktopTool,
  type DesktopTaskState,
  type ToolRun
} from './link'

const NOT_PAIRED_ROLE = 'Pair this browser with Off Grid AI Desktop to change task models.'

type FeatureRequests = Omit<
  DesktopLink,
  'state' | 'pair' | 'unpair' | 'startChat' | 'readChat' | 'stopChat' | 'controlChat' | 'guideChat'
>

/** Feature requests share the paired, sealed RPC owned by bridge-link. */
export function bridgeRequests(
  rpc: (method: RpcMethod, params?: Record<string, unknown>) => Promise<unknown>,
  pair: () => Promise<{ code: string }>
): FeatureRequests {
  const guard = async <T>(fallback: T, fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn()
    } catch {
      return fallback
    }
  }

  return {
    ...mediaLink(rpc),
    async vault(request: VaultRequest): Promise<VaultResponse> {
      if (request.type === 'pairingCode') {
        return { id: request.id, type: 'pairing', code: (await pair()).code }
      }
      try {
        // `kinds` tells Desktop which item kinds this version can show, so it sends no others.
        const parsed = parseResponse(await rpc('vault', { request, kinds: ENTRY_KINDS }))
        return (
          parsed ?? { id: request.id, type: 'error', message: 'Unexpected answer from the vault.' }
        )
      } catch (error) {
        if (error instanceof Unauthorized) {
          return request.type === 'status'
            ? { id: request.id, type: 'status', state: 'not_paired' }
            : { id: request.id, type: 'denied', reason: 'not_paired' }
        }
        const message = error instanceof Error ? error.message : 'failed'
        return message === 'pro_required' || message === 'vault_unavailable'
          ? { id: request.id, type: 'denied', reason: message }
          : { id: request.id, type: 'error', message }
      }
    },
    conversationPage: (params) =>
      rpc(params.query === undefined ? 'conversations.list' : 'conversations.search', {
        ...params
      }),
    listConversations: () =>
      guard([] as DesktopConversation[], async () => {
        const list = await rpc('conversations.list')
        return (Array.isArray(list) ? list : [])
          .map(parseConversation)
          .filter((c): c is DesktopConversation => c !== null)
      }),
    async putConversation(conversation) {
      try {
        await rpc('conversations.put', { conversation })
      } catch (error) {
        // The desktop names a refused edit as a conflict; anything else is a failed send.
        if (error instanceof Error && /conflict/i.test(error.message)) {
          throw new DesktopLinkError('conflict', error.message)
        }
        throw error
      }
    },
    async deleteConversation(id) {
      await rpc('conversations.delete', { id })
    },
    selectConversationVersion: (id, messageId, direction) =>
      rpc('conversations.selectVersion', { id, messageId, direction }),
    tools: (task) =>
      guard([] as DesktopTool[], async () => {
        const list = await rpc('tools.list', task === undefined ? {} : { task })
        return (Array.isArray(list) ? list : [])
          .map(parseTool)
          .filter((t): t is DesktopTool => t !== null)
      }),
    async runTool(name, args, tabId): Promise<ToolRun> {
      try {
        const r = (await rpc('tools.run', {
          name,
          args,
          ...(tabId === undefined ? {} : { tabId })
        })) as { ok?: unknown; output?: unknown; taskId?: unknown }
        const output = typeof r.output === 'string' ? r.output : ''
        const taskId = typeof r.taskId === 'string' && r.taskId ? r.taskId : undefined
        return r.ok === true
          ? { ok: true, output, ...(taskId ? { taskId } : {}) }
          : { ok: false, output }
      } catch (error) {
        return { ok: false, output: desktopErrorCopy(error) }
      }
    },
    async latestTask(since, taskId): Promise<DesktopTaskState | null> {
      try {
        return parseTaskState(
          await rpc('tasks.latest', { since, ...(taskId === undefined ? {} : { taskId }) })
        )
      } catch {
        return null
      }
    },

    async setTaskRole(task, role, modelId) {
      try {
        await rpc('models.setTaskRole', { task, role, modelId })
      } catch (error) {
        throw error instanceof Unauthorized
          ? new DesktopLinkError('not_paired', NOT_PAIRED_ROLE)
          : error
      }
    },

    async reportMeeting(platform): Promise<boolean> {
      try {
        return (await rpc('meeting.presence', { platform })) === true
      } catch {
        return false
      }
    },

    async stopTask(taskId): Promise<boolean> {
      try {
        return (await rpc('tasks.stop', { taskId })) === true
      } catch {
        return false
      }
    },

    settings: <S extends SettingsSection>(section: S) =>
      guard(null, async () => (await rpc('settings.get', { section })) as SettingsBySection[S]),

    watchSettings: (since?: number) =>
      guard(null, async () => {
        const reply = (await rpc('settings.watch', since === undefined ? {} : { since })) as {
          version?: unknown
        } | null
        return typeof reply?.version === 'number' ? reply.version : null
      }),

    // One method; the op names the /v1/writing/* call and the rest is its body.
    writing: (op, params) => rpc('writing', { request: { op, ...params } }),

    async setSettings<S extends SettingsSection>(section: S, patch: Record<string, unknown>) {
      try {
        return (await rpc('settings.set', { section, patch })) as SettingsBySection[S]
      } catch (error) {
        throw new Error(desktopErrorCopy(error))
      }
    }
  }
}
