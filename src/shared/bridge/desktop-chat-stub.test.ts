import { afterEach, describe, expect, it, vi } from 'vitest'
import { storedHistory } from '../../../e2e/fixtures/desktop-chat-history'
import { createDesktopChat } from '../../../e2e/fixtures/desktop-chat'
import type { ScriptedWebTask } from '../../../e2e/fixtures/desktop-web-task'
import type { DesktopConversation } from '../desktop/link'
import type { StubLink } from '../../../integration-tests/fixtures/desktop/stub-link'
import { parseChatStart, type ChatRead, type ChatStart, type ChatRequest } from './chat'
const start = () =>
  parseChatStart({ runId: 'run00001', conversationId: 'chat0001', prompt: 'new', mode: 'chat' })!
const prior: DesktopConversation = {
  id: 'chat0001',
  title: 'Chat',
  origin: 'desktop',
  createdAt: 1,
  updatedAt: 1,
  turns: [
    { role: 'user', content: 'image' },
    { role: 'assistant', content: '', image: 'data:image/png;base64,AA==' },
    { role: 'user', content: 'failed' },
    { role: 'assistant', content: 'Generation failed' },
    { role: 'user', content: 'stopped' },
    { role: 'assistant', content: '', stopped: true }
  ]
}
describe('e2e Desktop stored history', () => {
  it.each([0, 2, 4, 6])('keeps %s stored rows', (branchFrom) => {
    const input = { ...start(), branchFrom }
    expect(storedHistory(input, prior)).toEqual(prior.turns.slice(0, branchFrom))
    expect(input.conversationId === prior.id).toBe(branchFrom === prior.turns.length)
    expect(prior.turns).toHaveLength(6)
  })
  it('rejects a branch beyond stored rows', () => {
    expect(() => storedHistory({ ...start(), branchFrom: 7 }, prior)).toThrow(
      'This chat changed in Desktop. Open it again before you send.'
    )
  })
  it('ignores history on existing chats and uses it on new chats', () => {
    const input = { ...start(), history: [{ role: 'user' as const, content: 'injected' }] }
    expect(storedHistory(input, prior)).toEqual(prior.turns)
    expect(storedHistory(input)).toEqual(input.history)
    expect(storedHistory(start())).toEqual([])
  })
  it('keeps compatibility with old branches', () => {
    const input = { ...start(), branch: true, history: prior.turns.slice(2, 4) }
    expect(storedHistory(input, prior)).toEqual(prior.turns.slice(0, 4))
    expect(input.conversationId).not.toBe(prior.id)
    expect(storedHistory({ ...start(), branch: true, history: [] }, prior)).toEqual([])
    expect(() =>
      storedHistory(
        { ...start(), branch: true, history: [{ role: 'user', content: 'changed' }] },
        prior
      )
    ).toThrow('This chat changed in Desktop.')
  })
})

// Exercise the real fixture through the fetch boundary; no local server is needed.
describe('e2e Desktop run contract', () => {
  function fixture() {
    const rows = new Map<string, DesktopConversation>([[prior.id, prior]])
    const demo = {
      chats: {
        list: async () => [...rows.values()],
        put: async (c: DesktopConversation) => {
          rows.set(c.id, c)
        }
      }
    } as unknown as StubLink
    const requests: ChatStart[] = []
    const handler = createDesktopChat({
      chats: demo.chats,
      url: 'http://127.0.0.1:7878/v1',
      webTask: { latest: () => null } as unknown as ScriptedWebTask,
      requests
    })
    const request = (value: ChatRequest) =>
      handler(value, { id: 'browser1', name: 'Demo', publicKey: '', pairedAt: 1 })
    return { rows, request, requests }
  }
  afterEach(() => vi.unstubAllGlobals())
  it('parses starts and branches from stored rows before saving the prompt', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async (url: string) => new Response(url.endsWith('/settings') ? '{}' : 'data: [DONE]\n\n')
      )
    )
    const f = fixture()
    await expect(
      f.request({ action: 'start', input: { ...start(), branchFrom: -1 } })
    ).rejects.toThrow('invalid')
    const read = (await f.request({
      action: 'start',
      input: { ...start(), branchFrom: 4 }
    })) as ChatRead
    expect(read.conversationId).not.toBe(prior.id)
    expect(read.history).toEqual(
      prior.turns.slice(0, 4).map(({ role, content }) => ({ role, content }))
    )
    expect(f.rows.get(read.conversationId)?.turns).toHaveLength(5)
    await vi.waitFor(async () =>
      expect(
        ((await f.request({ action: 'read', runId: read.runId, cursor: 0 })) as ChatRead).done
      ).toBe(true)
    )
    expect(f.rows.get(read.conversationId)?.turns).toHaveLength(6)
    expect(f.rows.get(prior.id)).toEqual(prior)
    expect(
      ((await f.request({ action: 'read', runId: read.runId, cursor: 1 })) as ChatRead).history
    ).toBeUndefined()
  })
  it.each(['failed', 'stopped'] as const)('stores an assistant row for a %s run', async (kind) => {
    let streaming = false
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        if (url.endsWith('/settings')) {
          return new Response('{}')
        }
        streaming = true
        if (kind === 'failed') {
          return new Response('generation failed', { status: 500 })
        }
        return await new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener(
            'abort',
            () => reject(new DOMException('Stopped.', 'AbortError')),
            { once: true }
          )
        })
      })
    )
    const f = fixture()
    const read = (await f.request({
      action: 'start',
      input: { ...start(), conversationId: 'newchat01' }
    })) as ChatRead
    await vi.waitFor(() => expect(streaming).toBe(true))
    if (kind === 'stopped') {
      await f.request({ action: 'stop', runId: read.runId })
    }
    await vi.waitFor(async () =>
      expect(
        ((await f.request({ action: 'read', runId: read.runId, cursor: 0 })) as ChatRead).done
      ).toBe(true)
    )
    const turns = f.rows.get('newchat01')!.turns
    expect(turns).toHaveLength(2)
    expect(turns[0]).toEqual({ role: 'user', content: 'new' })
    if (kind === 'stopped') {
      expect(turns[1]).toEqual({ role: 'assistant', content: '', stopped: true })
    } else {
      expect(turns[1]?.content.length).toBeGreaterThan(0)
    }
  })
})
