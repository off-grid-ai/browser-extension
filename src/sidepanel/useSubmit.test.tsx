// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import { MAX_PROMPT_CHARS } from '@shared/bridge/chat'
import { useSubmit, type SubmitRequest } from './useSubmit'
import { useChat } from './useChat'
import { LONG_PROMPT_COPY } from './chat-request'
import type { NoticeInput } from './Banner'
import { panelBrowser } from '../../integration-tests/fixtures/browser/panel-browser'

// The browser is the boundary: the real chat hook, rpc and library store run against it. What
// left the panel is what the worker was asked (runtime messages) and what went on the chat port.
vi.mock('webextension-polyfill', async () => ({
  default: (await import('../../integration-tests/fixtures/browser/panel-browser')).panelBrowser
    .browser
}))
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)

/** Mount the panel's real chat and submit, settle its first load, and send one request. */
async function submitOnce(request: SubmitRequest) {
  panelBrowser.reset()
  panelBrowser.worker.answer = (asked) =>
    asked.type === 'chats.pull' ? { library: { version: 2, chats: [] }, origins: {} } : null
  const notices: NoticeInput[] = []
  let submit!: (request: SubmitRequest) => Promise<boolean>
  function Panel() {
    const chat = useChat(() => undefined)
    submit = useSubmit(chat, 'model', (notice) => void notices.push(notice))
    return null
  }
  const host = document.createElement('div')
  const root = createRoot(host)
  await act(async () => root.render(<Panel />))
  const before = panelBrowser.worker.requests().length
  let sent!: boolean
  await act(async () => {
    sent = await submit(request)
  })
  const asked = panelBrowser.worker.requests().slice(before)
  const posted = [...panelBrowser.worker.posted]
  await act(async () => root.unmount())
  return { sent, notices, asked, posted }
}

describe('panel prompt limit', () => {
  it.each([{}, { from: 0 }, { regenerate: 1 }])(
    'blocks a long prompt before page extraction or send: %o',
    async (action) => {
      const result = await submitOnce({
        text: 'x'.repeat(MAX_PROMPT_CHARS + 1),
        withPage: 'auto',
        ...action
      })
      expect(result.sent).toBe(false)
      expect(result.notices).toEqual([LONG_PROMPT_COPY])
      expect(result.asked).toEqual([])
      expect(result.posted).toEqual([])
    }
  )
  it('reads the page and starts the turn for a prompt at the limit', async () => {
    const result = await submitOnce({ text: 'x'.repeat(MAX_PROMPT_CHARS), withPage: 'auto' })
    expect(result.sent).toBe(true)
    expect(result.notices).not.toContain(LONG_PROMPT_COPY)
    expect(result.asked).toEqual([{ type: 'pageText' }])
    expect(result.posted).toHaveLength(1)
    const [{ frame }] = result.posted as [{ frame: { type: string; prompt: string } }]
    expect(frame.type).toBe('start')
    expect(frame.prompt).toHaveLength(MAX_PROMPT_CHARS)
  })
})
