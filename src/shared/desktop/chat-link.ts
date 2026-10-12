import { parseChatRead } from '../bridge/chat'
import { parseTaskGuidanceResult } from '../agent/task-view'
import { DesktopRequestError, type DesktopLink } from './link'
import { desktopErrorCopy, Unauthorized } from './desktop-errors'
import type { RpcMethod } from '../bridge/protocol'
export function chatLink(
  rpc: (method: RpcMethod, params: Record<string, unknown>) => Promise<unknown>
): Pick<DesktopLink, 'startChat' | 'readChat' | 'stopChat' | 'controlChat' | 'guideChat'> {
  const request: typeof rpc = async (method, params) => {
    try {
      return await rpc(method, params)
    } catch (error) {
      if (error instanceof Unauthorized) {
        throw error
      }
      if (error instanceof DesktopRequestError) {
        throw new DesktopRequestError(error.code, desktopErrorCopy(error))
      }
      throw new Error(desktopErrorCopy(error))
    }
  }
  return {
    async startChat(input) {
      const result = parseChatRead(await request('chat.start', { ...input }))
      if (!result) {
        throw new Error('Invalid chat response from Desktop.')
      }
      return result
    },
    async readChat(runId, cursor) {
      const result = parseChatRead(await request('chat.read', { runId, cursor }))
      if (!result) {
        throw new Error('Invalid chat response from Desktop.')
      }
      return result
    },
    stopChat: async (runId) => (await request('chat.stop', { runId })) === true,
    controlChat: async (runId, intent) =>
      (await request('chat.control', { runId, intent })) === true,
    guideChat: async (runId, text) =>
      parseTaskGuidanceResult(await request('chat.guide', { runId, text }))
  }
}
