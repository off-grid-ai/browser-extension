// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HistoryDrawer } from './HistoryDrawer'
import { SEARCH_OFFLINE } from '@shared/chat/history'
import type { HistoryPage, HistoryParams } from '@shared/chat/history'

// The browser is the boundary: the panel's real rpc sends a runtime message, and the worker's
// answer comes back from this fake. The drawer, its history controller and the page shaper run.
type Answer = HistoryPage | null | Promise<HistoryPage | null>
const worker = vi.hoisted(() => ({
  sent: [] as unknown[],
  answer: (_params: HistoryParams): Answer => ({ conversations: [] })
}))
vi.mock('webextension-polyfill', () => ({
  default: {
    runtime: {
      sendMessage: async (message: { payload: { type: string; params: HistoryParams } }) => {
        worker.sent.push(message)
        const page = await worker.answer(message.payload.params)
        if (page === null) {
          // As the browser rejects when the worker is unreachable.
          throw new Error('Could not establish connection. Receiving end does not exist.')
        }
        return { payload: page }
      }
    }
  }
}))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let root: Root
let host: HTMLDivElement
const cached = { id: 'cache', title: 'Cached chat', createdAt: 1, updatedAt: 2, turns: [] }
const hit = { id: 'hit', title: 'Desktop chat', createdAt: 1, updatedAt: 2, snippet: '<b>x</b>' }
const onOpen = vi.fn()
beforeEach(() => {
  vi.useFakeTimers()
  worker.sent = []
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
})
/** The params of every chats.page request the panel sent to the worker. */
function asked(): HistoryParams[] {
  return worker.sent.map((message) => {
    const { payload } = message as {
      source: string
      payload: { type: string; params: HistoryParams }
    }
    expect(message).toMatchObject({ source: 'offgrid', payload: { type: 'chats.page' } })
    return payload.params
  })
}
async function render(answer: (params: HistoryParams) => Answer, chats = [cached]) {
  worker.answer = answer
  await act(async () =>
    root.render(
      <HistoryDrawer
        library={{ version: 2, chats }}
        activeId={null}
        onOpen={onOpen}
        onDelete={() => undefined}
        onRename={() => undefined}
        onClose={() => undefined}
        onNewChat={() => undefined}
        onNavigate={() => undefined}
      />
    )
  )
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0)
  })
}
async function search(query: string) {
  const input = host.querySelector('input')!
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, query)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(250)
  })
}
function more() {
  return [...host.querySelectorAll('button')].find((b) => b.textContent === 'Load more')
}

describe('Desktop history drawer', () => {
  it('sends a trimmed query and renders snippets as React text', async () => {
    await render(() => ({ conversations: [hit] }))
    await search('  x  ')
    expect(asked().at(-1)).toEqual({ query: 'x', limit: 30 })
    expect(host.textContent).toContain('<b>x</b>')
    expect(host.querySelector('b')).toBeNull()
    act(() =>
      [...host.querySelectorAll('button')]
        .find((b) => b.textContent?.includes('Desktop chat'))!
        .click()
    )
    expect(onOpen).toHaveBeenCalledWith('hit')
  })
  it.each(['', 'x'])('appends pages and hides Load more without a cursor for %j', async (query) => {
    // As the desktop pages its history: the first page names a cursor, the last does not.
    await render((params) =>
      params.cursor === 'next'
        ? { conversations: [{ ...hit, id: 'second', title: 'Next chat' }] }
        : { conversations: [hit], nextCursor: 'next' }
    )
    if (query) await search(query)
    expect(more()).toBeDefined()
    await act(async () => more()!.click())
    expect(asked().at(-1)).toEqual({ limit: 30, cursor: 'next', ...(query ? { query } : {}) })
    expect(host.textContent).toContain('Desktop chat')
    expect(host.textContent).toContain('Next chat')
    expect(more()).toBeUndefined()
  })
  it('shows the offline message and keeps cached chats visible', async () => {
    await render(() => null)
    await search('missing')
    expect(host.textContent).toContain(SEARCH_OFFLINE)
    expect(host.textContent).toContain('Cached chat')
  })
  it('shows the offline message when the worker answers with a malformed page', async () => {
    await render(() => ({ rows: [] }) as unknown as HistoryPage)
    await search('missing')
    expect(host.textContent).toContain(SEARCH_OFFLINE)
    expect(host.textContent).toContain('Cached chat')
  })
  it('shows No matches for an empty Desktop search without a cache message', async () => {
    await render(() => ({ conversations: [] }))
    await search('missing')
    expect(host.textContent).toContain('No matches')
    expect(host.textContent).not.toContain('No cached chats')
  })
  it('uses the normal list for whitespace and debounces input', async () => {
    await render(() => ({ conversations: [] }))
    await search('   ')
    expect(asked().length).toBeGreaterThan(0)
    expect(asked().every((params) => !params.query)).toBe(true)
    expect(host.textContent).not.toContain('Results')
  })

  describe('loading state', () => {
    const list = () => host.querySelector('nav [aria-busy]')!
    /** The worker holds each reply until the test answers it. */
    function held() {
      let release: (page: HistoryPage) => void = () => undefined
      const answer = () =>
        new Promise<HistoryPage>((resolve) => {
          release = resolve
        })
      return { answer, reply: (rows: (typeof hit)[]) => release({ conversations: rows }) }
    }
    it('shows a loading state, not the empty note, until the first page lands', async () => {
      const desktop = held()
      await render(desktop.answer, [])
      expect(list().getAttribute('aria-busy')).toBe('true')
      expect(host.textContent).toContain('Loading chats')
      expect(host.textContent).not.toContain('No cached chats')
      await act(async () => desktop.reply([hit]))
      expect(list().getAttribute('aria-busy')).toBe('false')
      expect(host.textContent).not.toContain('Loading chats')
      expect(host.textContent).toContain('Desktop chat')
    })
    it('shows cached chats at once while the first page is asked for', async () => {
      const desktop = held()
      await render(desktop.answer)
      expect(host.textContent).toContain('Cached chat')
      expect(host.textContent).not.toContain('Loading chats')
    })
    it('waits on a search in a loading state, then shows its results', async () => {
      const desktop = held()
      await render(desktop.answer)
      await act(async () => desktop.reply([]))
      await search('desk')
      expect(list().getAttribute('aria-busy')).toBe('true')
      expect(host.textContent).toContain('Loading chats')
      expect(host.textContent).not.toContain('Cached chat')
      await act(async () => desktop.reply([hit]))
      expect(list().getAttribute('aria-busy')).toBe('false')
      expect(host.textContent).toContain('Desktop chat')
    })
  })
})
