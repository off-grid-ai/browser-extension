import { afterEach, describe, expect, it, vi } from 'vitest'
import * as libraryExports from './library'
import { RPC_METHODS } from '../bridge/protocol'
import { bridgeRequests } from '../desktop/bridge-requests'
import { envelope, parseRequest } from '../messaging/contracts'
import {
  createHistory,
  findHistoryConversation,
  historyLoaded,
  historyParams,
  openSavedChat,
  parseHistoryParams,
  shapeHistoryPage,
  type HistoryPage,
  type HistoryState
} from './history'

const row = { id: 'remote', title: 'Remote', createdAt: 1, updatedAt: 2, turns: [] }
const page: HistoryPage = { conversations: [row], nextCursor: 'next' }
afterEach(() => vi.useRealTimers())

describe('Desktop history', () => {
  it('has no local search export and mirrors the RPC order', () => {
    expect(libraryExports).not.toHaveProperty('searchChats')
    expect(RPC_METHODS[RPC_METHODS.indexOf('conversations.list') + 1]).toBe('conversations.search')
  })
  it('sends trimmed queries and a limit through the sealed Desktop interface', async () => {
    const rpc = vi.fn().mockResolvedValue(page)
    const link = bridgeRequests(rpc, async () => ({ code: '' }))
    await link.conversationPage(historyParams('  Lisbon  '))
    expect(rpc).toHaveBeenCalledWith('conversations.search', { query: 'Lisbon', limit: 30 })
    await link.conversationPage(historyParams(' ', 'next'))
    expect(rpc).toHaveBeenLastCalledWith('conversations.list', { limit: 30, cursor: 'next' })
    expect(
      parseRequest(envelope({ type: 'chats.page', params: { query: ' x ', limit: 30 } }))
    ).toEqual({ type: 'chats.page', params: { query: 'x', limit: 30 } })
    expect(parseRequest(envelope({ type: 'chats.read', id: 'remote' }))).toEqual({
      type: 'chats.read',
      id: 'remote'
    })
    expect(parseRequest(envelope({ type: 'chats.page', params: null }))).toBeNull()
  })
  it('validates limits, query length and cursor types', () => {
    for (const params of [
      { query: '' },
      { query: 3 },
      { query: 'x'.repeat(501) },
      { limit: 0 },
      { limit: 101 },
      { limit: 1.5 },
      { limit: '3' },
      { query: 'x', limit: 51 },
      { cursor: 3 }
    ]) {
      expect(parseHistoryParams(params)).toBeNull()
    }
    expect(parseHistoryParams({})).toEqual({})
    expect(parseHistoryParams({ limit: 100, cursor: '' })).toEqual({ limit: 100, cursor: '' })
    expect(parseHistoryParams({ query: 'x', limit: 50 })).toEqual({ query: 'x', limit: 50 })
    expect(parseRequest(envelope({ type: 'chats.read', id: '' }))).toBeNull()
  })
  it('supports bare arrays and pages, and rejects invalid responses', () => {
    expect(shapeHistoryPage([row])).toEqual({ conversations: [row] })
    expect(shapeHistoryPage(page)).toEqual(page)
    expect(() => shapeHistoryPage(null)).toThrow()
  })
  it.each(['', '  x  '])('debounces and appends the next page for %j', async (query) => {
    vi.useFakeTimers()
    const request = vi
      .fn()
      .mockResolvedValueOnce(page)
      .mockResolvedValueOnce({ conversations: [{ ...row, id: 'second' }] })
    let state: HistoryState | undefined
    const history = createHistory(request, (value) => {
      state = value
    })
    history.query(query)
    history.more()
    expect(request).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(query ? 249 : 0)
    if (query) {
      expect(request).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
    }
    expect(request).toHaveBeenCalledWith(historyParams(query))
    history.more()
    await vi.advanceTimersByTimeAsync(0)
    expect(request).toHaveBeenLastCalledWith(historyParams(query, 'next'))
    expect(state?.page?.conversations.map((c) => c.id)).toEqual(['remote', 'second'])
    expect(state?.page?.nextCursor).toBeUndefined()
    history.more()
    expect(request).toHaveBeenCalledTimes(2)
    history.dispose()
  })
  it('rejects old replies and cancels pending debounce on disposal', async () => {
    vi.useFakeTimers()
    let resolve!: (value: HistoryPage) => void
    const request = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<HistoryPage>((r) => {
            resolve = r
          })
      )
      .mockResolvedValue({ conversations: [] })
    let state!: HistoryState
    const history = createHistory(request, (value) => {
      state = value
    })
    history.query('old')
    await vi.advanceTimersByTimeAsync(250)
    history.query('new')
    resolve(page)
    await vi.advanceTimersByTimeAsync(250)
    expect(state.query).toBe('new')
    expect(state.page?.conversations).toEqual([])
    history.query('cancel')
    history.dispose()
    await vi.advanceTimersByTimeAsync(250)
    expect(request).toHaveBeenCalledTimes(2)
  })
  it.each([null, new Error('offline')])('reports an unreachable Desktop', async (answer) => {
    vi.useFakeTimers()
    const request = vi.fn().mockImplementation(async () => {
      if (answer instanceof Error) throw answer
      return answer
    })
    let state!: HistoryState
    const history = createHistory(request, (value) => {
      state = value
    })
    history.query('x')
    await vi.advanceTimersByTimeAsync(250)
    expect(state.offline).toBe(true)
    expect(state.page).toBeNull()
    history.dispose()
  })
  it('loads a transcript beyond the first page for the existing open path', async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce({ conversations: [], nextCursor: 'next' })
      .mockResolvedValueOnce({ conversations: [row] })
    expect(await findHistoryConversation(request, 'remote')).toEqual(row)
    expect(request).toHaveBeenLastCalledWith({ limit: 100, cursor: 'next' })
    expect(await findHistoryConversation(async () => ({ conversations: [] }), 'missing')).toBeNull()
    expect(
      await findHistoryConversation(
        async () => ({ conversations: [], nextCursor: 'same' }),
        'missing'
      )
    ).toBeNull()
  })
  it('reuses the cached or fetched transcript with the same open callback', async () => {
    const open = vi.fn()
    const request = vi.fn().mockResolvedValue(row)
    openSavedChat({ library: { version: 2, chats: [row] }, id: row.id }, request, open)
    expect(open).toHaveBeenCalledWith(row)
    expect(request).not.toHaveBeenCalled()
    openSavedChat({ library: { version: 2, chats: [] }, id: row.id }, request, open)
    await Promise.resolve()
    expect(open).toHaveBeenCalledTimes(2)
    openSavedChat({ library: { version: 2, chats: [] }, id: row.id }, async () => null, open)
    await Promise.resolve()
    expect(open).toHaveBeenCalledTimes(2)
  })
})

describe('historyLoaded', () => {
  const pending: HistoryState = { query: '', page: null, loading: true, offline: false }
  it('waits on the first page only when nothing is cached', () => {
    expect(historyLoaded(pending, 0)).toBe(false)
    expect(historyLoaded(pending, 2)).toBe(true)
  })
  it('waits on a search until its results are in, cache or not', () => {
    expect(historyLoaded({ ...pending, query: 'tax' }, 2)).toBe(false)
  })
  it('is loaded once the page lands or the desktop did not answer', () => {
    expect(historyLoaded({ ...pending, loading: false, page }, 0)).toBe(true)
    expect(historyLoaded({ ...pending, loading: false, offline: true }, 0)).toBe(true)
  })
  it('stays loaded while a further page is asked for', () => {
    expect(historyLoaded({ ...pending, page }, 0)).toBe(true)
  })
})
