// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MAX_PROMPT_CHARS } from '@shared/bridge/chat'
import { useSubmit, type SubmitRequest } from './useSubmit'
import type { UseChat } from './useChat'
import { LONG_PROMPT_COPY } from './chat-request'
import { rpc } from './rpc'
vi.mock('./rpc', () => ({ rpc: vi.fn() }))
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
afterEach(() => vi.clearAllMocks())

describe('panel prompt limit', () => {
  it.each([{}, { from: 0 }, { regenerate: 1 }])(
    'blocks a long prompt before page extraction or send: %o',
    async (action) => {
      const chat = {
        busy: false,
        send: vi.fn(),
        regenerate: vi.fn(),
        askAgainFrom: vi.fn()
      } as unknown as UseChat
      const notice = vi.fn()
      let submit!: (request: SubmitRequest) => Promise<boolean>
      function Panel() {
        submit = useSubmit(chat, 'model', notice)
        return null
      }
      const host = document.createElement('div')
      const root = createRoot(host)
      await act(async () => root.render(<Panel />))
      expect(
        await submit({ text: 'x'.repeat(MAX_PROMPT_CHARS + 1), withPage: 'auto', ...action })
      ).toBe(false)
      expect(notice).toHaveBeenCalledWith(LONG_PROMPT_COPY)
      expect(rpc).not.toHaveBeenCalled()
      expect(chat.send).not.toHaveBeenCalled()
      expect(chat.regenerate).not.toHaveBeenCalled()
      expect(chat.askAgainFrom).not.toHaveBeenCalled()
      await act(async () => root.unmount())
    }
  )
})
