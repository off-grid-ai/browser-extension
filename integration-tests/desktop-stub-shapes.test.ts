import { afterEach, describe, expect, it, vi } from 'vitest'
import { createStubSettings } from './fixtures/desktop/stub-settings'
import { FREE, PRO, desktopFeatures } from '../e2e/fixtures/desktop-bridge'
import { createDesktopChat } from '../e2e/fixtures/desktop-chat'
import {
  createDesktopConversations,
  putDesktopConversation
} from '../e2e/fixtures/desktop-conversations'
import { storedHistory } from '../e2e/fixtures/desktop-chat-history'
import { MAX_HISTORY_TURNS, type ChatRead, type ChatStart } from '../src/shared/bridge/chat'
import type { PairedBrowser } from './fixtures/bridge/service'
import type { DesktopConversation } from '../src/shared/desktop/link'
import { parseDesktopEvent } from '../src/shared/messaging/port'

const browser: PairedBrowser = { id: 'browser1', name: 'Demo browser', publicKey: '', pairedAt: 1 }
const input: ChatStart = {
  runId: 'run00001',
  conversationId: 'chat0001',
  prompt: 'Draw a demo tree',
  mode: 'image',
  tabId: 7
}
const image = 'data:image/png;base64,YQ=='
const prior: DesktopConversation = {
  id: input.conversationId,
  title: 'Demo',
  origin: 'desktop',
  createdAt: 1,
  updatedAt: 2,
  turns: [
    { role: 'user', content: 'old' },
    { role: 'assistant', content: 'answer', image }
  ]
}
function setup(pro = true) {
  const chats = createDesktopConversations([prior])
  const webTask = {
    start: vi.fn(),
    latest: () => null,
    stop: vi.fn(() => false),
    pace: { stepMs: 1 }
  }
  const chat = createDesktopChat({
    chats,
    url: 'http://desktop.invalid/v1',
    webTask,
    available: () => pro
  })
  return { chat, chats, webTask }
}
async function finish(chat: ReturnType<typeof createDesktopChat>): Promise<ChatRead> {
  let read!: ChatRead
  await vi.waitFor(async () => {
    read = (await chat({ action: 'read', runId: input.runId, cursor: 0 }, browser)) as ChatRead
    expect(read.done).toBe(true)
  })
  return read
}
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
describe('e2e Desktop contract shapes', () => {
  it.each([FREE, PRO])('pins state features for pro=$pro', (profile) => {
    expect(desktopFeatures(profile, 'offgrid_browser')).toEqual({
      browserChat: profile.pro ? 2 : 0,
      pro: profile.pro,
      chats: profile.pro,
      tools: profile.pro,
      connectors: profile.pro,
      vault: profile.pro,
      browserTasks: false,
      // Scribe is Pro: the desktop announces writing only with Pro on.
      ...(profile.pro ? { writing: true } : {})
    })
    expect(desktopFeatures(profile, 'default_browser').browserTasks).toBe(profile.pro)
  })
  it('Free rejects chat requests but permits disconnect', async () => {
    const { chat } = setup(false)
    await expect(chat({ action: 'start', input }, browser)).rejects.toThrow('chat_unavailable')
    await expect(chat({ action: 'read', runId: input.runId, cursor: 0 }, browser)).rejects.toThrow(
      'chat_unavailable'
    )
    await expect(chat({ action: 'disconnect' }, browser)).resolves.toBe(true)
  })
  it('Pro sends metadata only at cursor zero and stores image, not imageDataUrl', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ data: [{ b64_json: 'YQ==' }] })))
    )
    const { chat, chats } = setup()
    const start = (await chat({ action: 'start', input }, browser)) as ChatRead
    expect(start).toEqual({
      runId: input.runId,
      conversationId: input.conversationId,
      prompt: input.prompt,
      tabId: 7,
      history: prior.turns.map(({ role, content }) => ({ role, content })),
      cursor: 1,
      events: [{ type: 'accepted', usedPageText: false, usedImage: false }],
      done: false
    })
    const all = await finish(chat)
    expect(all.events).toEqual([
      ...start.events,
      { type: 'image', dataUrl: image },
      { type: 'done' }
    ])
    const later = (await chat(
      { action: 'read', runId: input.runId, cursor: 1 },
      browser
    )) as ChatRead
    expect(Object.keys(later).sort()).toEqual([
      'conversationId',
      'cursor',
      'done',
      'events',
      'runId'
    ])
    expect(later.events).toEqual(all.events.slice(1))
    expect((await chats.list())[0]?.turns.at(-1)).toEqual({
      role: 'assistant',
      content: '',
      image,
      desktopTurnIndex: 3
    })
    expect(await chat({ action: 'conversations' }, browser)).toEqual(await chats.list())
    await expect(
      chat({ action: 'guide', runId: input.runId, text: 'demo' }, browser)
    ).resolves.toEqual({ accepted: false, reason: 'This chat has no running task.' })
  })
  it('ends a successful chat with Pro generation metrics', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async (url: string) =>
          new Response(
            url.endsWith('/settings')
              ? '{}'
              : [
                  'data: {"choices":[{"delta":{"content":"Hello from the stub"}}]}',
                  'data: {"choices":[],"usage":{"prompt_tokens":12,"completion_tokens":5}}',
                  'data: {"choices":[],"timings":{"predicted_per_second":42.5}}',
                  'data: [DONE]'
                ].join('\n\n') + '\n\n'
          )
      )
    )
    const { chat } = setup()
    await chat({ action: 'start', input: { ...input, mode: 'chat' } }, browser)
    const terminal = (await finish(chat)).events.at(-1)
    const expected = {
      type: 'done',
      metrics: { model: 'stub-model', promptTokens: 12, completionTokens: 5, tokensPerSecond: 42.5 }
    }
    expect(terminal).toEqual(expected)
    expect(parseDesktopEvent(terminal)).toEqual(expected)
  })
  it('omits the metrics key when a successful stream has no metrics', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async (url: string) => new Response(url.endsWith('/settings') ? '{}' : 'data: [DONE]\n\n')
      )
    )
    const { chat } = setup()
    await chat({ action: 'start', input: { ...input, mode: 'chat' } }, browser)
    expect((await finish(chat)).events.at(-1)).toEqual({ type: 'done' })
  })
  it.each(['failed', 'stopped'] as const)('omits collected metrics on a %s chat', async (kind) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        if (url.endsWith('/settings')) {
          return new Response('{}')
        }
        return new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(
                new TextEncoder().encode(
                  'data: {"choices":[{"delta":{"content":"Partial"}}],"timings":{"prompt_n":12,"predicted_n":5,"predicted_per_second":42.5}}\n\n'
                )
              )
              if (kind === 'failed') {
                setTimeout(() => controller.error(new Error('Synthetic stream failure')), 10)
              } else {
                init.signal?.addEventListener(
                  'abort',
                  () => controller.error(new DOMException('Stopped.', 'AbortError')),
                  { once: true }
                )
              }
            }
          })
        )
      })
    )
    const { chat } = setup()
    await chat({ action: 'start', input: { ...input, mode: 'chat' } }, browser)
    if (kind === 'stopped') {
      await vi.waitFor(async () => {
        const read = (await chat(
          { action: 'read', runId: input.runId, cursor: 0 },
          browser
        )) as ChatRead
        expect(read.events).toContainEqual({ type: 'delta', content: 'Partial', reasoning: '' })
      })
      await chat({ action: 'stop', runId: input.runId }, browser)
    }
    const events = (await finish(chat)).events
    expect(events).toContainEqual({ type: 'delta', content: 'Partial', reasoning: '' })
    expect(events.at(-1)).toEqual({
      type: 'error',
      kind: kind === 'stopped' ? 'aborted' : 'desktop',
      message: expect.any(String)
    })
    expect(events.some((event) => Object.hasOwn(event as object, 'metrics'))).toBe(false)
  })
  it('isolates runs by browser, including duplicate starts and disconnect', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => undefined))
    )
    const { chat } = setup()
    await chat({ action: 'start', input }, browser)
    const other = { ...browser, id: 'browser2' }
    await expect(chat({ action: 'start', input }, other)).rejects.toThrow('run_not_found')
    await expect(chat({ action: 'read', runId: input.runId, cursor: 0 }, other)).rejects.toThrow(
      'run_not_found'
    )
    await expect(
      chat({ action: 'start', input: { ...input, runId: 'run00002' } }, browser)
    ).rejects.toThrow('This chat is already running.')
    await chat({ action: 'disconnect' }, other)
    expect(
      ((await chat({ action: 'read', runId: input.runId, cursor: 0 }, browser)) as ChatRead).done
    ).toBe(false)
  })
  it('retains Desktop history beyond the browser cache and branches without losing images', async () => {
    const turns = Array.from({ length: MAX_HISTORY_TURNS + 2 }, (_, i) => ({
      role: 'assistant' as const,
      content: String(i),
      image
    }))
    const chats = createDesktopConversations([{ ...prior, turns }])
    const row = (await chats.list())[0]!
    expect(row.turns).toHaveLength(MAX_HISTORY_TURNS + 2)
    const branched = { ...input, branchFrom: 1 }
    expect(storedHistory(branched, row)).toEqual(row.turns.slice(0, 1))
    expect(branched.conversationId).not.toBe(row.id)
    expect(row.turns[0]?.image).toBe(image)
    expect(() => storedHistory({ ...input, branchFrom: turns.length + 1 }, row)).toThrow(
      'This chat changed in Desktop. Open it again before you send.'
    )
  })
  it('bounds only the cursor-zero read window, not the stored transcript', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"data":[{"b64_json":"YQ=="}]}'))
    )
    const { chat, chats } = setup()
    const turns = Array.from({ length: MAX_HISTORY_TURNS + 2 }, (_, i) => ({
      role: 'user' as const,
      content: `${i}${'x'.repeat(20000)}`
    }))
    await chats.put({ ...prior, turns })
    const read = (await chat({ action: 'start', input }, browser)) as ChatRead
    expect(read.history).toHaveLength(MAX_HISTORY_TURNS)
    expect(read.history?.[0]?.content).toBe(turns[2]!.content.slice(0, 20000))
    await finish(chat)
    expect((await chats.list())[0]?.turns).toHaveLength(MAX_HISTORY_TURNS + 4)
  })
  it('uses a new browser title and origin for a branch, with a 48-character title limit', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"data":[{"b64_json":"YQ=="}]}'))
    )
    const { chat, chats } = setup()
    const prompt = 'demo '.repeat(20)
    const read = (await chat(
      { action: 'start', input: { ...input, prompt, branchFrom: 0 } },
      browser
    )) as ChatRead
    expect(read.conversationId).not.toBe(prior.id)
    await finish(chat)
    expect((await chats.list()).find((row) => row.id === read.conversationId)).toMatchObject({
      title: prompt.slice(0, 48),
      origin: 'browser'
    })
    expect((await chats.list()).find((row) => row.id === prior.id)?.title).toBe(prior.title)
  })
  it('branches an empty legacy history even when the stored chat is empty', () => {
    const branched = { ...input, branch: true, history: [] }
    expect(storedHistory(branched, { ...prior, turns: [] })).toEqual([])
    expect(branched.conversationId).not.toBe(prior.id)
  })
  it('does not claim an image was used when the text model has no vision', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"data":[{"b64_json":"YQ=="}]}'))
    )
    const { chats, webTask } = setup()
    const chat = createDesktopChat({
      chats,
      webTask,
      url: 'http://desktop.invalid/v1',
      hasVision: () => false
    })
    const read = (await chat(
      { action: 'start', input: { ...input, imageDataUrl: image } },
      browser
    )) as ChatRead
    expect(read.events[0]).toEqual({ type: 'accepted', usedPageText: false, usedImage: false })
    await finish(chat)
  })
  it('ends a run with the Desktop save error when the answer cannot be saved', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"data":[{"b64_json":"YQ=="}]}'))
    )
    const { chat, chats } = setup()
    vi.spyOn(chats, 'put')
      .mockResolvedValueOnce()
      .mockRejectedValueOnce(new Error('synthetic disk failure'))
    await chat({ action: 'start', input }, browser)
    expect((await finish(chat)).events.at(-1)).toEqual({
      type: 'error',
      kind: 'desktop',
      message: 'Desktop could not save the answer.'
    })
  })
  it('uses the Desktop invalid error for malformed browser conversation writes', async () => {
    const { chats } = setup()
    await expect(putDesktopConversation(chats, null)).rejects.toThrow('invalid')
    await expect(
      putDesktopConversation(chats, { ...prior, turns: [{ role: 'tool', content: 'demo' }] })
    ).rejects.toThrow('invalid')
    await putDesktopConversation(chats, prior)
    expect((await chats.list())[0]?.turns[1]?.image).toBe(image)
  })
})

describe('stub Desktop settings authority fields', () => {
  it('returns Text choices, active identity, availability and tab active flags', () => {
    const text = createStubSettings().read('text')!
    expect(text.options).toMatchObject({
      thinkingBudgets: [0, 512, 1024, 2048, 4096, 8192],
      draftModels: [],
      dflashModels: []
    })
    expect(
      text.options?.speculativeModes.every(
        (mode) => typeof mode.disabled === 'boolean' && typeof mode.label === 'string'
      )
    ).toBe(true)
    expect(text).toMatchObject({
      activeModelId: 'demo-chat',
      availability: { vision: true, agent: true },
      modelsByTab: { text: [{ id: 'demo-chat', label: 'Demo chat', active: true }] }
    })
  })
  it('returns strategies with roles and availability, task choices and remote availability', () => {
    const settings = createStubSettings()
    expect(
      settings
        .read('tasks')
        .strategies?.every(
          (strategy) =>
            typeof strategy.available === 'boolean' &&
            Array.isArray(strategy.decision) &&
            Array.isArray(strategy.grounding) &&
            Array.isArray(strategy.reasoner)
        )
    ).toBe(true)
    expect(Object.keys(settings.read('tasks').options!)).toEqual([
      'contexts',
      'screenshotSizes',
      'visualHistory',
      'checkpoints',
      'rails',
      'browserTargets'
    ])
    expect(settings.read('remote').servers[0]).toMatchObject({ available: true })
    settings.write('text', { reasoningBudget: 512 })
    expect(settings.read('text')).toMatchObject({
      reasoningBudget: 512,
      availability: { agent: true }
    })
  })
})
