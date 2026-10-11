import { afterEach, expect, it, vi } from 'vitest'
import { createChatExecutor, type Run } from '../e2e/fixtures/desktop-chat-execution'
import { createDesktopConversations } from '../e2e/fixtures/desktop-conversations'
import { describe } from '../src/shared/gateway/errors'
import { parseDesktopEvent } from '../src/shared/messaging/port'

function truncatedResponse(): Response {
  const frames = ['Hello', ' from the stub']
  return new Response(
    new ReadableStream({
      pull(controller) {
        const content = frames.shift()
        if (content === undefined) {
          controller.error(new Error('Synthetic dropped connection'))
          return
        }
        controller.enqueue(
          new TextEncoder().encode(
            `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`
          )
        )
      }
    })
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
})

it.each(['no-projector', 'truncated'] as const)(
  'keeps the %s stub error explanation through panel event parsing without a listener',
  async (scenario) => {
    // Match gateway.ts at the fetch boundary; run the real stub executor and gateway client.
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/settings')) {
          return new Response('{}')
        }
        if (scenario === 'no-projector') {
          return new Response(
            JSON.stringify({
              error: 'Active chat model does not support image input (no vision projector)'
            }),
            { status: 400 }
          )
        }
        return truncatedResponse()
      })
    )
    const run: Run = {
      input: {
        runId: 'run00001',
        conversationId: 'chat0001',
        prompt: 'Explain this screenshot',
        mode: 'chat',
        imageDataUrl: 'data:image/png;base64,YQ=='
      },
      browserId: 'browser1',
      at: 1,
      conversation: {
        id: 'chat0001',
        title: 'Demo',
        origin: 'browser',
        createdAt: 1,
        updatedAt: 1,
        turns: []
      },
      events: [],
      controller: new AbortController(),
      done: false
    }
    const execute = createChatExecutor({
      chats: createDesktopConversations([]),
      url: 'http://desktop.invalid/v1',
      webTask: { start: vi.fn(), latest: () => null, stop: () => false, pace: { stepMs: 1 } }
    })
    await execute(run)
    const expected = {
      type: 'error',
      kind: 'desktop',
      message: describe(scenario === 'no-projector' ? 'no-vision-support' : 'stream-interrupted')
        .message
    }
    expect(run.done).toBe(true)
    expect(run.events.at(-1)).toEqual(expected)
    expect(parseDesktopEvent(run.events.at(-1))).toEqual(expected)
    if (scenario === 'truncated') {
      const parsed = run.events.map(parseDesktopEvent)
      expect(parsed).toContainEqual({ type: 'delta', content: 'Hello', reasoning: '' })
      expect(parsed).toContainEqual({ type: 'delta', content: ' from the stub', reasoning: '' })
    }
  }
)
