// Sending a turn: gather page text if asked, then hand the request to the chat hook.
// A shell (excluded from coverage); request shaping is shared/chat/prompt.ts.

import { useCallback } from 'react'
import type { PageTextResult } from '@shared/messaging/contracts'
import type { ChatMode } from '@shared/messaging/port'
import { rpc } from './rpc'
import type { UseChat } from './useChat'

export interface SubmitRequest {
  readonly text: string
  readonly withPage: boolean
  readonly image?: string
  readonly mode?: ChatMode
}

export function useSubmit(
  chat: UseChat,
  modelId: string,
  onNotice: (notice: string | null) => void
): (request: SubmitRequest) => Promise<boolean> {
  return useCallback(
    async (request) => {
      if (!request.text.trim() || chat.busy || !modelId) {
        return false
      }
      onNotice(null)
      let pageText: string | undefined
      if (request.withPage) {
        const result = await rpc<PageTextResult>({ type: 'pageText' })
        if (!result?.ok) {
          // Say so rather than silently sending a context-free question — the user asked
          // about the page and would otherwise read the answer as being about it.
          onNotice(result?.reason ?? 'Could not read this page.')
          return false
        }
        pageText = result.text
      }
      chat.send(request.text, {
        model: modelId,
        ...(pageText === undefined ? {} : { pageText }),
        ...(request.image === undefined ? {} : { imageDataUrl: request.image }),
        ...(request.mode && request.mode !== 'chat' ? { mode: request.mode } : {})
      })
      return true
    },
    [chat, modelId, onNotice]
  )
}
