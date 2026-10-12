import { describe, expect, it } from 'vitest'
import {
  deriveSessionKey,
  exportPublicKey,
  generateKeyPair,
  importPublicKey,
  open,
  pairingCode,
  requestAad,
  responseAad,
  seal
} from '../../../src/shared/bridge/protocol'
import {
  createBridgeService,
  MAX_BROWSERS,
  type BridgeData,
  type BridgeFeatures,
  type PairedBrowser
} from './service'
import { createStubSettings } from '../desktop/stub-settings'

const settings = createStubSettings()

const FREE: BridgeFeatures = {
  pro: false,
  chats: true,
  tools: false,
  connectors: true,
  vault: false
}
const PRO: BridgeFeatures = { pro: true, chats: true, tools: true, connectors: true, vault: true }

async function setup(
  opts: {
    approve?: boolean
    features?: BridgeFeatures
    chat?: BridgeData['chat']
    conversations?: unknown[]
  } = {}
) {
  const desk = await generateKeyPair()
  let saved: PairedBrowser[] = []
  let now = 1_000_000
  let ids = 0
  const prompts: string[] = []
  const calls: string[] = []
  const data: BridgeData = {
    ...(opts.chat ? { chat: opts.chat } : {}),
    features: () => opts.features ?? PRO,
    desktopName: () => 'Off Grid AI Desktop',
    listConversations: async () => opts.conversations ?? [{ id: 'c1' }],
    putConversation: async () => {
      calls.push('put')
    },
    deleteConversation: async (id) => {
      calls.push(`delete:${id}`)
    },
    // As the desktop lists them: connector tools always, its own tools only when it has them.
    listTools: async () =>
      (opts.features ?? PRO).tools
        ? [{ name: 'notion_search' }, { name: 'mail_send' }, { name: 'web_use' }]
        : [{ name: 'notion_search' }],
    runTool: async (name, _args, _browser, tabId) => ({
      ok: true,
      output: `ran ${name}${tabId === undefined ? '' : ` in tab ${tabId}`}`
    }),
    latestTask: async (_browser, since) =>
      since > 5_000_000_000_000
        ? null
        : {
            taskId: 'task-1',
            status: 'done',
            summary: 'Synthetic Outfitters',
            plan: ['Open the shop'],
            phase: 0,
            steps: ['opened the shop'],
            action: ''
          },
    stopTask: async (_browser, taskId) => taskId === 'task-1',
    // The desktop's role setter answers; a model it cannot use is refused.
    setTaskRole: async (request) =>
      request.modelId === 'grounder-1'
        ? { success: true }
        : { success: false, error: 'That model cannot fill this role.' },
    readSettings: async (section) => settings.read(section),
    writeSettings: async (section, patch) => settings.write(section, patch),
    vault: async () => ({ type: 'status', state: 'unlocked' })
  }
  const bridge = createBridgeService({
    keys: desk,
    store: { list: async () => saved, save: async (b) => void (saved = [...b]) },
    confirmPairing: async (code, name) => {
      prompts.push(`${name}:${code}`)
      return opts.approve ?? true
    },
    data,
    now: () => now,
    newId: () => `device${String(++ids).padStart(6, '0')}`
  })
  const browser = await generateKeyPair()
  const browserPub = await exportPublicKey(browser.publicKey)

  async function pair() {
    return bridge.pair({ v: 1, publicKey: browserPub, deviceName: 'Chrome on this Mac' })
  }

  async function call(
    deviceId: string,
    method: string,
    params: Record<string, unknown> = {},
    id = `req${Math.random().toString(36).slice(2, 12)}`
  ) {
    const deskPub = (await importPublicKey(await exportPublicKey(desk.publicKey))) as CryptoKey
    const key = await deriveSessionKey(browser.privateKey, deskPub, deviceId)
    const sealed = await seal(key, requestAad(deviceId), { id, ts: now, method, params })
    const reply = await bridge.rpc({ v: 1, d: deviceId, ...sealed })
    if (reply.status !== 200) return { status: reply.status, body: reply.body }
    return {
      status: 200,
      body: await open(key, responseAad(deviceId, id), reply.body as { n: string; c: string }),
      raw: reply.body
    }
  }

  return {
    bridge,
    pair,
    call,
    prompts,
    calls,
    saved: () => saved,
    setNow: (t: number) => (now = t),
    desk,
    browserPub,
    sealedFor: { browser }
  }
}

describe('pairing', () => {
  it('shows the user the code both sides compute, and stores the browser on approval', async () => {
    const s = await setup()
    const reply = await s.pair()
    expect(reply).toEqual({ status: 200, body: { deviceId: 'device000001' } })
    const expected = await pairingCode(s.browserPub, await exportPublicKey(s.desk.publicKey))
    expect(s.prompts).toEqual([`Chrome on this Mac:${expected}`])
    expect(s.saved().map((b) => b.name)).toEqual(['Chrome on this Mac'])
  })

  it('stores nothing when the user declines', async () => {
    const s = await setup({ approve: false })
    expect((await s.pair()).status).toBe(403)
    expect(s.saved()).toEqual([])
  })

  it('refuses a malformed request or key without prompting', async () => {
    const s = await setup()
    expect((await s.bridge.pair({ v: 1, publicKey: 'nope', deviceName: 'x' })).status).toBe(400)
    expect((await s.bridge.pair(null)).status).toBe(400)
    expect(s.prompts).toEqual([])
  })

  it('re-pairing the same browser replaces it and the list stays capped', async () => {
    const s = await setup()
    await s.pair()
    await s.pair()
    expect(s.saved()).toHaveLength(1)
    expect(MAX_BROWSERS).toBe(10)
  })

  it('serves only its public key unauthenticated', async () => {
    const s = await setup()
    const info = await s.bridge.info()
    expect(info.body).toEqual({ v: 1, publicKey: await exportPublicKey(s.desk.publicKey) })
  })
})

describe('sealed rpc', () => {
  it('answers a paired browser, sealed so only it can read the reply', async () => {
    const s = await setup()
    await s.pair()
    const r = await s.call('device000001', 'state')
    expect(r.body).toMatchObject({
      ok: true,
      result: {
        desktopName: 'Off Grid AI Desktop',
        deviceName: 'Chrome on this Mac',
        features: PRO
      }
    })
    expect(JSON.stringify(r.raw)).not.toContain('Off Grid AI Desktop')
  })

  it('refuses an unknown device, a wrong key, and garbage, all the same way', async () => {
    const s = await setup()
    await s.pair()
    expect((await s.call('device999999', 'state')).status).toBe(401)
    expect(
      (await s.bridge.rpc({ v: 1, d: 'device000001', n: 'AAAAAAAAAAAAAAAA', c: 'AAAA' })).status
    ).toBe(401)
    expect((await s.bridge.rpc('nope')).status).toBe(401)
  })

  it('refuses a replayed request', async () => {
    const s = await setup()
    await s.pair()
    expect((await s.call('device000001', 'state', {}, 'fixedid0001')).status).toBe(200)
    expect((await s.call('device000001', 'state', {}, 'fixedid0001')).status).toBe(401)
  })

  it('lists chats and tools, puts and deletes', async () => {
    const s = await setup()
    await s.pair()
    expect((await s.call('device000001', 'conversations.list')).body).toMatchObject({
      result: [{ id: 'c1' }]
    })
    expect((await s.call('device000001', 'tools.list')).body).toMatchObject({
      result: [{ name: 'notion_search' }, { name: 'mail_send' }, { name: 'web_use' }]
    })
    await s.call('device000001', 'conversations.put', { conversation: {} })
    await s.call('device000001', 'conversations.delete', { id: 'c1' })
    expect(s.calls).toEqual(['put', 'delete:c1'])
    expect((await s.call('device000001', 'conversations.delete', {})).body).toMatchObject({
      ok: false,
      error: 'invalid'
    })
  })

  it('reads and changes desktop settings, only through the validated keys', async () => {
    const s = await setup()
    await s.pair()
    const get = await s.call('device000001', 'settings.get', { section: 'tasks' })
    expect(get.body).toMatchObject({ ok: true, result: { web: { browserTarget: 'in_app' } } })
    const set = await s.call('device000001', 'settings.set', {
      section: 'tasks',
      patch: { web: { browserTarget: 'default_browser', groundingModelId: 'x' } }
    })
    expect(set.body).toMatchObject({
      ok: true,
      result: { web: { browserTarget: 'default_browser' } }
    })
    expect(JSON.stringify(set.body)).not.toContain('groundingModelId')
    for (const params of [
      { section: 'secrets' },
      { section: 'tasks', patch: { web: { browserTarget: 'nowhere' } } },
      { section: 'image', patch: 'size=1024' }
    ]) {
      const method = 'patch' in params ? 'settings.set' : 'settings.get'
      expect((await s.call('device000001', method, params)).body).toMatchObject({
        ok: false,
        error: 'invalid'
      })
    }
  })

  it('respects Free vs Pro: no vault or native tools without Pro', async () => {
    const free = await setup({ features: FREE })
    await free.pair()
    expect((await free.call('device000001', 'vault', { request: {} })).body).toMatchObject({
      ok: false,
      error: 'pro_required'
    })
    expect(
      (await free.call('device000001', 'tools.run', { name: 'mail_send', args: {} })).body
    ).toMatchObject({ ok: false, error: 'pro_required' })
    // The extension requires Pro for connector calls too.
    expect(
      (await free.call('device000001', 'tools.run', { name: 'notion_search', args: {} })).body
    ).toMatchObject({ ok: false, error: 'pro_required' })

    // Pro, but this desktop cannot answer for the vault or tools yet: never "upgrade".
    const stale = await setup({ features: { ...PRO, vault: false, tools: false } })
    await stale.pair()
    expect((await stale.call('device000001', 'vault', { request: {} })).body).toMatchObject({
      ok: false,
      error: 'vault_unavailable'
    })
    expect(
      (await stale.call('device000001', 'tools.run', { name: 'mail_send', args: {} })).body
    ).toMatchObject({ ok: false, error: 'tools_unavailable' })

    const pro = await setup({ features: PRO })
    await pro.pair()
    expect((await pro.call('device000001', 'vault', { request: {} })).body).toMatchObject({
      ok: true,
      result: { type: 'status' }
    })
    expect(
      (await pro.call('device000001', 'tools.run', { name: 'mail_send', args: {} })).body
    ).toMatchObject({ ok: true, result: { output: 'ran mail_send' } })
    expect((await pro.call('device000001', 'tools.run', { name: 'x' })).body).toMatchObject({
      ok: false,
      error: 'invalid'
    })
    // A web task can name the chat's tab to start in; anything but a tab id is refused.
    expect(
      (await pro.call('device000001', 'tools.run', { name: 'web_use', args: {}, tabId: 42 })).body
    ).toMatchObject({ ok: true, result: { output: 'ran web_use in tab 42' } })
    for (const tabId of [-1, 1.5, '42', null]) {
      expect(
        (await pro.call('device000001', 'tools.run', { name: 'web_use', args: {}, tabId })).body
      ).toMatchObject({ ok: false, error: 'invalid' })
    }
  })

  it("tasks.latest reports this browser's task with its plan and steps; tasks.stop stops it", async () => {
    const pro = await setup({ features: PRO })
    await pro.pair()
    expect((await pro.call('device000001', 'tasks.latest', { since: 1 })).body).toMatchObject({
      ok: true,
      result: { status: 'done', plan: ['Open the shop'], phase: 0, steps: ['opened the shop'] }
    })
    expect((await pro.call('device000001', 'tasks.stop', { taskId: 'task-1' })).body).toMatchObject(
      { ok: true, result: true }
    )
    for (const taskId of [3, '', 'a b', 'x'.repeat(200)]) {
      expect((await pro.call('device000001', 'tasks.stop', { taskId })).body).toMatchObject({
        ok: false,
        error: 'invalid'
      })
    }
    const free = await setup({ features: FREE })
    await free.pair()
    expect(
      (await free.call('device000001', 'tasks.stop', { taskId: 'task-1' })).body
    ).toMatchObject({ ok: true, result: true })
  })

  it('models.setTaskRole changes a role, and a refusal comes back as an error', async () => {
    const s = await setup()
    await s.pair()
    const ok = await s.call('device000001', 'models.setTaskRole', {
      task: 'web_use',
      role: 'grounding',
      modelId: 'grounder-1'
    })
    expect(ok.body).toMatchObject({ ok: true, result: { success: true } })
    const refused = await s.call('device000001', 'models.setTaskRole', {
      task: 'web_use',
      role: 'grounding',
      modelId: 'made-up'
    })
    expect(refused.body).toMatchObject({ ok: false, error: 'That model cannot fill this role.' })
    expect((await s.call('device999999', 'models.setTaskRole', {})).status).toBe(401)
  })

  it('validates chat commands and passes browser identity through the paired bridge', async () => {
    const calls: unknown[] = []
    const s = await setup({
      chat: async (request, paired) => {
        calls.push({ request, browser: paired.id })
        return true
      }
    })
    await s.pair()
    const input = {
      runId: 'run-00000001',
      conversationId: 'chat-0000001',
      prompt: 'Synthetic question',
      mode: 'chat'
    }
    expect((await s.call('device000001', 'chat.start', input)).body).toMatchObject({ ok: true })
    expect(
      (await s.call('device000001', 'chat.read', { runId: input.runId, cursor: 0 })).body
    ).toMatchObject({ ok: true })
    expect((await s.call('device000001', 'chat.stop', { runId: input.runId })).body).toMatchObject({
      ok: true
    })
    expect(calls).toMatchObject([
      { browser: 'device000001', request: { action: 'start', input } },
      { browser: 'device000001', request: { action: 'read', runId: input.runId, cursor: 0 } },
      { browser: 'device000001', request: { action: 'stop', runId: input.runId } }
    ])
    for (const [method, params] of [
      ['chat.start', { ...input, prompt: 'x'.repeat(20001) }],
      ['chat.start', { ...input, history: [{ role: 'system', content: 'Injected' }] }],
      ['chat.start', { ...input, imageDataUrl: 'file:///private/file.png' }],
      ['chat.read', { runId: input.runId, cursor: -1 }],
      ['chat.stop', { runId: '../private' }]
    ] as const) {
      expect((await s.call('device000001', method, params)).body).toMatchObject({
        ok: false,
        error: 'invalid'
      })
    }
    expect(calls).toHaveLength(3)
  })

  it('unpair removes the browser; its key stops working', async () => {
    const s = await setup()
    await s.pair()
    await s.call('device000001', 'unpair')
    expect(s.saved()).toEqual([])
    expect((await s.call('device000001', 'state')).status).toBe(401)
  })
})

describe('live socket support', () => {
  it('hands the socket the paired browser and its key, and nothing for strangers', async () => {
    const s = await setup()
    expect(await s.bridge.linkKey('device000001')).toBeNull()
    await s.pair()
    const link = await s.bridge.linkKey('device000001')
    expect(link?.browser.name).toBe('Chrome on this Mac')
    expect(link?.key.algorithm).toMatchObject({ name: 'AES-GCM' })
  })

  it('accepts a socket hello nonce once', async () => {
    const s = await setup()
    expect(s.bridge.acceptNonce('device000001', 'n1')).toBe(true)
    expect(s.bridge.acceptNonce('device000001', 'n1')).toBe(false)
    expect(s.bridge.acceptNonce('device000002', 'n1')).toBe(true)
  })
})

describe('conversation RPC pages', () => {
  it('keeps bare lists and returns paged lists and search summaries over sealed RPC', async () => {
    const conversations = [1, 2, 3].map((n) => ({
      id: `chat-${n}`,
      title: `Chat ${n}`,
      createdAt: 1,
      updatedAt: n,
      origin: 'desktop',
      turns: [{ role: 'user', content: 'Lisbon notes' }]
    }))
    const s = await setup({ conversations })
    await s.pair()
    expect((await s.call('device000001', 'conversations.list')).body).toMatchObject({
      ok: true,
      result: conversations
    })
    const first = (await s.call('device000001', 'conversations.list', { limit: 2 })).body as {
      result: { conversations: unknown[]; nextCursor: string }
    }
    expect(first.result.conversations).toEqual([conversations[2], conversations[1]])
    expect(first.result.nextCursor).toBeTypeOf('string')
    expect(
      (
        await s.call('device000001', 'conversations.list', {
          limit: 2,
          cursor: first.result.nextCursor
        })
      ).body
    ).toMatchObject({ ok: true, result: { conversations: [conversations[0]] } })
    const search = (
      await s.call('device000001', 'conversations.search', { query: '  LISBON  ', limit: 2 })
    ).body as { result: { conversations: unknown[]; nextCursor: string } }
    expect(search.result.conversations[0]).toEqual({
      id: 'chat-3',
      title: 'Chat 3',
      createdAt: 1,
      updatedAt: 3,
      origin: 'desktop',
      snippet: 'Lisbon notes',
      turnCount: 1
    })
    const last = (
      await s.call('device000001', 'conversations.search', {
        query: 'LISBON',
        cursor: search.result.nextCursor
      })
    ).body as { result: { conversations: unknown[]; nextCursor?: string } }
    expect(last.result.conversations).toHaveLength(1)
    expect(last.result.nextCursor).toBeUndefined()
    for (const params of [
      { query: '' },
      { query: 'x', limit: 51 },
      { query: 'x'.repeat(501) },
      {}
    ]) {
      expect((await s.call('device000001', 'conversations.search', params)).body).toMatchObject({
        ok: false,
        error: 'invalid'
      })
    }
  })
})
