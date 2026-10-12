// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useSubmit, type SubmitRequest } from './useSubmit'
import type { UseChat } from './useChat'

const pageReads = vi.hoisted(() => [] as Array<(reply: unknown) => void>)
vi.mock('webextension-polyfill', () => ({
  default: {
    runtime: {
      sendMessage: () => new Promise((resolve) => pageReads.push(resolve))
    }
  }
}))
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)

let root: ReturnType<typeof createRoot>
afterEach(async () => {
  await act(async () => root.unmount())
  pageReads.splice(0)
})

async function mountSubmit() {
  const sent: Parameters<UseChat['send']>[] = []
  const regenerated: Parameters<UseChat['regenerate']>[] = []
  const askedAgain: Parameters<UseChat['askAgainFrom']>[] = []
  const chat = {
    busy: false,
    send: (...args: Parameters<UseChat['send']>) => sent.push(args),
    regenerate: (...args: Parameters<UseChat['regenerate']>) => regenerated.push(args),
    askAgainFrom: (...args: Parameters<UseChat['askAgainFrom']>) => askedAgain.push(args)
  } as unknown as UseChat
  let submit!: (request: SubmitRequest) => Promise<boolean>
  function Panel() {
    submit = useSubmit(chat, 'model', () => undefined)
    return null
  }
  root = createRoot(document.createElement('div'))
  await act(async () => root.render(<Panel />))
  return { submit, sent }
}

const page = { title: 'Page', url: 'https://example.test/', text: 'Body' }

function resolvePage() {
  pageReads.shift()!({ payload: { ok: true, ...page } })
}

describe('panel submit single-flight', () => {
  it('sends once when two submits arrive while the page is being read', async () => {
    const { submit, sent } = await mountSubmit()
    const first = submit({ text: 'Summarize', withPage: true })
    const second = submit({ text: 'Summarize', withPage: true })

    resolvePage()
    expect(await Promise.all([first, second])).toEqual([true, false])
    expect(sent).toEqual([['Summarize', { model: 'model', page }]])
  })

  it('accepts a new submit after the first submit settles', async () => {
    const { submit, sent } = await mountSubmit()
    const first = submit({ text: 'Summarize', withPage: true })
    resolvePage()
    expect(await first).toBe(true)

    const next = submit({ text: 'Summarize', withPage: true })
    resolvePage()
    expect(await next).toBe(true)
    expect(sent).toEqual([
      ['Summarize', { model: 'model', page }],
      ['Summarize', { model: 'model', page }]
    ])
  })
})
