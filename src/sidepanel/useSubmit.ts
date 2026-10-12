// Sending a turn: gather the page's text when there is one, then hand the request to the chat
// hook.
// A shell (excluded from coverage); Desktop owns request shaping.

import { useCallback, useRef } from 'react'
import type { ChatStart } from '@shared/bridge/chat'
import { chatPage } from '@shared/extract/page-text'
import type { PageTextResult } from '@shared/messaging/contracts'
import type { ChatMode } from '@shared/messaging/port'
import { promptTooLong, LONG_PROMPT_COPY } from './chat-request'
import { rpc } from './rpc'
import type { UseChat } from './useChat'
import type { NoticeInput, NoticeSink } from './Banner'

/**
 * What a send carries for the composer's mode, for a new message and for Edit and Resend alike:
 * Chat and Agent include the readable page; Image only carries the image request.
 */
export function modeRequest(mode: ChatMode): Pick<SubmitRequest, 'withPage' | 'mode'> {
  return mode === 'chat'
    ? { withPage: 'auto' }
    : { withPage: mode === 'agent' ? 'auto' : false, mode }
}

export interface SubmitRequest {
  readonly text: string
  /**
   * true: the question is about the page; say so if it cannot be read. 'auto': send it when it
   * can be read and carry on without it otherwise (the composer's default). false: never.
   */
  readonly withPage: boolean | 'auto'
  readonly image?: string
  readonly mode?: ChatMode
  /** Ask again from the user message at this index (Edit, Resend), dropping what follows. */
  readonly from?: number
  /** Regenerate the answer at this index as a new version (`text` is its question). */
  readonly regenerate?: number
}

export function useSubmit(
  chat: UseChat,
  modelId: string,
  onNotice: NoticeSink
): (request: SubmitRequest) => Promise<boolean> {
  const inFlight = useRef<boolean>(false)
  const submit = useCallback(
    async (request: SubmitRequest): Promise<boolean> => {
      if (!request.text.trim() || chat.busy || !modelId) {
        return false
      }
      if (promptTooLong(request.text)) {
        onNotice(LONG_PROMPT_COPY)
        return false
      }
      if (inFlight.current) {
        return false
      }
      // A second click while the page is being read would start a second Desktop run.
      inFlight.current = true
      try {
        onNotice(null)
        const read = await readPage(request.withPage)
        if ('failure' in read) {
          // Say so rather than silently sending a context-free question — the user asked
          // about the page and would otherwise read the answer as being about it. With
          // 'auto', no readable page (a browser page, no access yet) is an ordinary turn.
          onNotice(pageFailure(read.failure, () => void submit(request)))
          return false
        }
        const { page } = read
        const options = {
          model: modelId,
          ...(page === undefined ? {} : { page }),
          ...(request.image === undefined ? {} : { imageDataUrl: request.image }),
          ...(request.mode && request.mode !== 'chat' ? { mode: request.mode } : {})
        }
        if (request.regenerate !== undefined) {
          chat.regenerate(options, request.regenerate)
        } else if (request.from !== undefined) {
          chat.askAgainFrom(request.from, request.text, options)
        } else {
          chat.send(request.text, options)
        }
        return true
      } finally {
        inFlight.current = false
      }
    },
    [chat, modelId, onNotice]
  )
  return submit
}

/** The page a send carries, fitted to what Desktop accepts so a long address cannot drop the turn. */
async function readPage(
  withPage: SubmitRequest['withPage']
): Promise<{ readonly page?: ChatStart['page'] } | { readonly failure: PageTextResult | null }> {
  if (!withPage) {
    return {}
  }
  const result = await rpc<PageTextResult>({ type: 'pageText' })
  const page = result?.ok ? chatPage(result) : null
  if (page) {
    return { page }
  }
  return withPage === true ? { failure: result?.ok ? null : result } : {}
}

/** A page-read failure as a notice: a one-click grant when access is the fix. */
function pageFailure(result: PageTextResult | null, retry: () => void): NoticeInput {
  const text = result && !result.ok ? result.reason : 'Could not read this page.'
  return result && !result.ok && result.needsAccess ? { text, needsAccess: true, retry } : text
}
