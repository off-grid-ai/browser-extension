import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDesktopChat } from '../e2e/fixtures/desktop-chat'
import { createScriptedWebTask } from '../e2e/fixtures/desktop-web-task'
import type { DesktopSide } from '../e2e/fixtures/desktop-bridge'
import type { ChatRead, ChatRequest } from '../src/shared/bridge/chat'
import { createStubLink } from './fixtures/desktop/stub-link'
import { createMemoryStore } from './fixtures/desktop/kv'

function harness() {
  const request = vi.fn<DesktopSide['request']>(async (op) => {
    if (op === 'tab.adopt') {
      return { tabId: 42 }
    }
    return { text: 'textbox "Search products" [ref=e1]' }
  })
  const webTask = createScriptedWebTask(async () => ({ request, events: [] }))
  const handler = createDesktopChat({
    chats: createStubLink(createMemoryStore(), () => Date.now()).chats,
    url: 'http://127.0.0.1:7878/v1',
    webTask
  })
  const chat = (value: ChatRequest) =>
    handler(value, { id: 'browser1', name: 'Demo', publicKey: '', pairedAt: 1 })
  const start = () =>
    chat({
      action: 'start',
      input: {
        runId: 'test-run',
        conversationId: 'test-chat',
        prompt: 'Search this shop for boots',
        mode: 'agent',
        tabId: 42
      }
    })
  return { request, webTask, chat, start }
}

afterEach(() => vi.useRealTimers())

describe('stub Desktop stop contract', () => {
  it.each(['stop', 'control'] as const)('detaches an adopted tab after chat.%s', async (action) => {
    vi.useFakeTimers()
    const h = harness()
    await h.start()
    await vi.advanceTimersByTimeAsync(400)
    expect(h.request).toHaveBeenCalledWith('tab.adopt', { tabId: 42 })
    expect(await h.chat({ action, runId: 'test-run', intent: 'stop' })).toBe(true)
    expect(h.webTask.latest(0)?.status).toBe('stopped')
    await vi.advanceTimersByTimeAsync(400)
    expect(h.request.mock.calls.filter(([op]) => op === 'cdp.detach')).toEqual([
      ['cdp.detach', { tabId: 42 }]
    ])
    const read = (await h.chat({ action: 'read', runId: 'test-run', cursor: 0 })) as ChatRead
    expect(read.done).toBe(true)
    if (action === 'stop') {
      expect(read.events).toContainEqual({ type: 'error', kind: 'aborted', message: 'Stopped.' })
      expect(read.events).not.toContainEqual(
        expect.objectContaining({
          type: 'task',
          task: expect.objectContaining({ status: 'stopped' })
        })
      )
    } else {
      expect(read.events).toContainEqual(
        expect.objectContaining({
          type: 'task',
          task: expect.objectContaining({ status: 'stopped' })
        })
      )
    }
  })

  it('does not detach a tab stopped before adoption', async () => {
    vi.useFakeTimers()
    const h = harness()
    await h.start()
    await h.chat({ action: 'stop', runId: 'test-run' })
    await vi.advanceTimersByTimeAsync(800)
    expect(h.request).not.toHaveBeenCalled()
  })
  it('keeps separate tasks and omits its internal timestamp from responses', async () => {
    vi.useFakeTimers()
    const h = harness()
    h.webTask.start(41, 'demo one')
    const first = h.webTask.latest(0)!
    h.webTask.start(42, 'demo two')
    const second = h.webTask.latest(0)!
    expect(first.taskId).not.toBe(second.taskId)
    expect(Object.keys(first).sort()).toEqual([
      'action',
      'phase',
      'plan',
      'status',
      'steps',
      'summary',
      'taskId'
    ])
    expect(h.webTask.stop(first.taskId)).toBe(true)
    expect(h.webTask.latest(0, first.taskId)?.status).toBe('stopped')
    expect(h.webTask.latest(0, second.taskId)?.status).toBe('running')
    h.webTask.stop(second.taskId)
    await vi.advanceTimersByTimeAsync(800)
    expect(h.request).not.toHaveBeenCalled()
  })
})
