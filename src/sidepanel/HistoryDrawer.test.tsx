// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HistoryDrawer } from './HistoryDrawer'
import { SEARCH_OFFLINE } from '@shared/chat/history'
import type { HistoryRequest } from '@shared/chat/history'

vi.mock('./rpc', () => ({ rpc: vi.fn() }))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let root: Root
let host: HTMLDivElement
const cached = { id: 'cache', title: 'Cached chat', createdAt: 1, updatedAt: 2, turns: [] }
const hit = { id: 'hit', title: 'Desktop chat', createdAt: 1, updatedAt: 2, snippet: '<b>x</b>' }
const onOpen = vi.fn()
beforeEach(() => {
  vi.useFakeTimers()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
})
async function render(requestPage: HistoryRequest) {
  await act(async () =>
    root.render(
      <HistoryDrawer
        library={{ version: 2, chats: [cached] }}
        activeId={null}
        onOpen={onOpen}
        onDelete={() => undefined}
        onRename={() => undefined}
        onClose={() => undefined}
        onNewChat={() => undefined}
        onNavigate={() => undefined}
        requestPage={requestPage}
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
    const request = vi.fn().mockResolvedValue({ conversations: [hit] })
    await render(request)
    await search('  x  ')
    expect(request).toHaveBeenLastCalledWith({ query: 'x', limit: 30 })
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
    const request = vi.fn().mockResolvedValue({ conversations: [hit], nextCursor: 'next' })
    await render(request)
    if (query) await search(query)
    expect(more()).toBeDefined()
    request.mockResolvedValue({ conversations: [{ ...hit, id: 'second', title: 'Next chat' }] })
    await act(async () => more()!.click())
    expect(request).toHaveBeenLastCalledWith({
      limit: 30,
      cursor: 'next',
      ...(query ? { query } : {})
    })
    expect(host.textContent).toContain('Desktop chat')
    expect(host.textContent).toContain('Next chat')
    expect(more()).toBeUndefined()
  })
  it('shows the offline message and keeps cached chats visible', async () => {
    await render(async () => null)
    await search('missing')
    expect(host.textContent).toContain(SEARCH_OFFLINE)
    expect(host.textContent).toContain('Cached chat')
  })
  it('shows No matches for an empty Desktop search without a cache message', async () => {
    await render(async () => ({ conversations: [] }))
    await search('missing')
    expect(host.textContent).toContain('No matches')
    expect(host.textContent).not.toContain('No cached chats')
  })
  it('uses the normal list for whitespace and debounces input', async () => {
    const request = vi.fn().mockResolvedValue({ conversations: [] })
    await render(request)
    await search('   ')
    expect(request.mock.calls.every(([params]) => !params.query)).toBe(true)
    expect(host.textContent).not.toContain('Results')
  })
})
