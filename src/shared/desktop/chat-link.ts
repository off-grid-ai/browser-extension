import { parseChatRead } from '../bridge/chat'
import type { DesktopLink } from './link'
import type { RpcMethod } from '../bridge/protocol'
export function chatLink(
  rpc: (method: RpcMethod, params: Record<string, unknown>) => Promise<unknown>
): Pick<DesktopLink, 'startChat' | 'readChat' | 'stopChat'> {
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
    stopChat: async (runId) => (await rpc('chat.stop', { runId })) === true
  }
}
