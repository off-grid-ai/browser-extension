import { parseChatRead } from '../bridge/chat'
import { parseTaskGuidanceResult } from '../agent/task-view'
import type { DesktopLink } from './link'
import type { RpcMethod } from '../bridge/protocol'
export function chatLink(
  rpc: (method: RpcMethod, params: Record<string, unknown>) => Promise<unknown>
): Pick<DesktopLink, 'startChat' | 'readChat' | 'stopChat' | 'controlChat' | 'guideChat'> {
  return {
    async startChat(input) {
      const result = parseChatRead(await rpc('chat.start', { ...input }))
      if (!result) throw new Error('Invalid chat response from Desktop.')
      return result
    },
    async readChat(runId, cursor) {
      const result = parseChatRead(await rpc('chat.read', { runId, cursor }))
      if (!result) throw new Error('Invalid chat response from Desktop.')
      return result
    },
    stopChat: async (runId) => (await rpc('chat.stop', { runId })) === true,
    controlChat: async (runId, intent) => (await rpc('chat.control', { runId, intent })) === true,
    guideChat: async (runId, text) =>
      parseTaskGuidanceResult(await rpc('chat.guide', { runId, text }))
  }
}
