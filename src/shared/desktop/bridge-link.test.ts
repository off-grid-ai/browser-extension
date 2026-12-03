import { createDesktopMedia } from '../../../e2e/fixtures/desktop-media'
import { createManagementState } from '../../../e2e/fixtures/management'
import { MAX_TRANSCRIBE_AUDIO_BYTES, MAX_SPEAK_TEXT_CHARS } from '../bridge/limits'
import { describe, expect, it, vi } from 'vitest'
import type { Transport } from '../gateway/client'
import { generateKeyPair } from '../bridge/protocol'
import {
  createBridgeService,
  type BridgeData,
  type BridgeFeatures
} from '../../../integration-tests/fixtures/bridge/service'
import { createBridgeLink, linkCredentials, type BridgeIdentity } from './bridge-link'
import { ERROR_COPY } from './desktop-errors'
import { createStubSettings } from '../../../integration-tests/fixtures/desktop/stub-settings'
import { isConflict, settled } from './link'
import { ENTRY_KINDS } from '../vault/types'

const settings = createStubSettings()

// The real client against the real bridge service, wired by a transport that plays HTTP.
// Only the desktop's data and the user's click on the confirm dialog are fakes.

const FREE: BridgeFeatures = {
  pro: false,
  chats: true,
  tools: false,
  connectors: true,
  vault: false
}
const PRO: BridgeFeatures = { pro: true, chats: true, tools: true, connectors: true, vault: true }

async function world(opts: { approve?: boolean; features?: BridgeFeatures } = {}) {
  const wire: string[] = []
  const urls: string[] = []
  const management = createManagementState()
  const pushed: unknown[] = []
  const roles: unknown[] = []
  const vaultKinds: unknown[] = []
  // What the desktop reports about itself. A test may change it later, as a desktop update would.
  const desktop: { features: unknown; name: unknown } = {
    features: opts.features ?? PRO,
    name: 'Off Grid AI Desktop'
  }
  const data: BridgeData = {
    media: createDesktopMedia(management),
    features: () => desktop.features as BridgeFeatures,
    desktopName: () => desktop.name as string,
    listConversations: async () => [
      {
        id: 'conv-12345678',
        title: 'Trip notes',
        createdAt: 1,
        updatedAt: 2,
        origin: 'desktop',
        turns: [{ role: 'user', content: 'Lisbon?' }]
      },
      { id: 'bad' }
    ],
    putConversation: async (c) => {
      const title = (c as { title?: unknown }).title
      if (title === 'Refused edit') {
        // As the desktop refuses an edit to history it has moved on from.
        throw new Error('conflict')
      }
      if (title === 'Unwritable') {
        throw new Error('failed')
      }
      pushed.push(c)
    },
    deleteConversation: async () => undefined,
    // As the desktop lists them: connector tools always, its own tools only when it has them.
    listTools: async (task) =>
      [
        {
          name: 'notion_search',
          description: 'Search Notion',
          parameters: { type: 'object' },
          source: 'connector',
          connector: 'Notion'
        },
        { name: 'bad name!' },
        ...((opts.features ?? PRO).tools
          ? [
              {
                name: 'mail_send',
                description: 'Send mail',
                parameters: { type: 'object' },
                source: 'native'
              },
              {
                name: 'web_use',
                description: 'Web task',
                parameters: { type: 'object' },
                source: 'native'
              }
            ]
          : [])
      ].filter((tool) => task === undefined || task.includes(tool.name)),
    runTool: async (name, _args, _browser, tabId) => ({
      ok: true,
      output: `ran ${name}${tabId === undefined ? '' : ` in tab ${tabId}`}`
    }),
    latestTask: async (_browser, since) =>
      since > 5_000_000_000_000
        ? null
        : {
            taskId: 'task-1',
            status: 'running',
            summary: '',
            plan: ['Open the shop', 'Search for boots'],
            phase: 1,
            steps: ['opened the shop'],
            action: 'Typing boots'
          },
    stopTask: async (_browser, taskId) => taskId === 'task-1',
    // As the desktop's role setter answers: a vision model can ground, a text model cannot.
    setTaskRole: async (request) => {
      roles.push(request)
      return request.modelId === 'synthetic-text-model'
        ? { success: false, error: 'That model cannot fill this role.' }
        : { success: true }
    },
    readSettings: async (section) => settings.read(section),
    writeSettings: async (section, patch) => settings.write(section, patch),
    vault: async (request, _browser, kinds) => {
      vaultKinds.push(kinds)
      return { id: (request as { id: string }).id, type: 'status', state: 'unlocked' }
    }
  }
  let confirm: (ok: boolean) => void = () => undefined
  const confirmed = new Promise<boolean>((r) => (confirm = r))
  const service = createBridgeService({
    keys: await generateKeyPair(),
    store: (() => {
      let saved: never[] = []
      return { list: async () => saved, save: async (b: never[]) => void (saved = [...b]) }
    })(),
    confirmPairing: async () => confirmed,
    data,
    now: () => Date.now(),
    newId: () => 'device000001'
  })
  let failure: 'offline' | 'unauthorized' | 'malformed' | null = null
  const transport: Transport = {
    async request(url, init) {
      urls.push(url)
      if (!/\/extension\/(rpc|info|pair)$/.test(url)) throw new Error('Plain HTTP forbidden')
      if (failure === 'offline') {
        throw new Error('Connection refused')
      }
      if (failure) {
        return {
          ok: false,
          status: failure === 'unauthorized' ? 401 : 503,
          text: async () => 'Unavailable',
          async *stream() {}
        }
      }
      wire.push(String(init.body ?? ''))
      const body = init.body ? JSON.parse(String(init.body)) : null
      const reply = url.endsWith('/extension/info')
        ? await service.info()
        : url.endsWith('/extension/pair')
          ? await service.pair(body)
          : await service.rpc(body)
      const text = JSON.stringify(reply.body)
      return {
        ok: reply.status < 300,
        status: reply.status,
        text: async () => text,
        async *stream() {}
      }
    }
  }
  let identity: BridgeIdentity | null = null
  let n = 0
  const link = createBridgeLink({
    transport,
    keys: { load: async () => identity, save: async (i) => void (identity = i) },
    deviceName: 'Chrome on this Mac',
    now: () => Date.now(),
    newId: () => `req${String(++n).padStart(8, '0')}`
  })
  return {
    link,
    desktop,
    fail: (value: typeof failure) => {
      failure = value
    },
    wire,
    urls,
    management,
    pushed,
    roles,
    vaultKinds,
    approve: () => confirm(opts.approve ?? true),
    identity: () => identity,
    transport
  }
}

async function paired(features?: BridgeFeatures) {
  const w = await world(features ? { features } : {})
  await w.link.pair()
  w.approve()
  await expect.poll(async () => (await w.link.state()).paired).toBe(true)
  return w
}

describe('BridgeLink against the real bridge service', () => {
  it.each(['deviceId', 'desktopKey'] as const)(
    'reports unpaired without a network probe when stored keys lack %s',
    async (missing) => {
      const request = vi.fn().mockRejectedValue(new Error('Connection refused'))
      const identity: BridgeIdentity = {
        keyPair: await generateKeyPair(false),
        deviceId: 'device000001',
        desktopKey: 'unused',
        [missing]: undefined
      }
      const link = createBridgeLink({
        transport: { request },
        keys: { load: async () => identity, save: async () => undefined },
        deviceName: 'Chrome',
        now: Date.now,
        newId: () => 'req00000001'
      })
      expect(await link.hasPairing()).toBe(false)
      expect(await link.state()).toMatchObject({ definitive: true, paired: false })
      expect(request).not.toHaveBeenCalled()
    }
  )

  it('drops invalid features and uses the default name from a malformed desktop state', async () => {
    const w = await paired()
    // Invalid values at the desktop boundary still arrive over the real sealed transport.
    w.desktop.features = { pro: 'yes' }
    w.desktop.name = 42
    const state = await w.link.state()
    expect(state).toMatchObject({
      definitive: true,
      paired: true,
      desktopName: 'Off Grid AI Desktop'
    })
    expect(state).not.toHaveProperty('features')
  })

  it('reports no stored pairing without a network probe', async () => {
    const request = vi.fn().mockRejectedValue(new Error('Connection refused'))
    const link = createBridgeLink({
      transport: { request },
      keys: { load: async () => null, save: async () => undefined },
      deviceName: 'Chrome',
      now: Date.now,
      newId: () => 'req00000001'
    })
    expect(await link.hasPairing()).toBe(false)
    expect(await link.state()).toMatchObject({ definitive: true, paired: false })
    expect(request).not.toHaveBeenCalled()
  })

  it('pairs: shows a six-word code, waits for the desktop, then is paired', async () => {
    const w = await world()
    const { code } = await w.link.pair()
    expect(code.split('-')).toHaveLength(6)
    expect(await w.link.state()).toMatchObject({
      definitive: true,
      paired: false,
      pairing: 'waiting'
    })
    w.approve()
    await expect.poll(async () => (await w.link.state()).paired).toBe(true)
    expect(await w.link.state()).toMatchObject({
      mode: 'sync',
      definitive: true,
      paired: true,
      features: PRO,
      desktopName: 'Off Grid AI Desktop'
    })
  })

  it('checks stored pairing keys without a network request', async () => {
    const w = await paired()
    const request = vi.fn().mockRejectedValue(new Error('Connection refused'))
    const link = createBridgeLink({
      transport: { request },
      keys: { load: async () => w.identity(), save: async () => undefined },
      deviceName: 'Chrome',
      now: Date.now,
      newId: () => 'req00000001'
    })
    expect(await link.hasPairing()).toBe(true)
    expect(request).not.toHaveBeenCalled()
  })

  it('marks transport failures as uncertain and recovers on the next state poll', async () => {
    const w = await paired()
    for (const failure of ['offline', 'malformed'] as const) {
      w.fail(failure)
      expect(await w.link.state()).toMatchObject({ definitive: false, paired: false })
    }
    w.fail(null)
    expect(await w.link.state()).toMatchObject({ definitive: true, paired: true, features: PRO })
  })

  it('distinguishes a desktop pairing rejection from a transport failure', async () => {
    const w = await paired()
    w.fail('unauthorized')
    expect(await w.link.state()).toMatchObject({ definitive: true, paired: false })
  })

  it('says this browser was removed when Desktop refuses its pairing, and not when it never paired', async () => {
    const w = await paired()
    w.fail('unauthorized')
    expect((await w.link.state()).removed).toBe(true)
    expect((await (await world()).link.state()).removed).toBeUndefined()
  })

  it('two desktops taking turns on one address: each is paired once, never again', async () => {
    // The installed app and a dev build both want :7878; whichever starts first answers there.
    const installed = await world()
    const dev = await world()
    let answering = installed
    let identity: BridgeIdentity | null = null
    let n = 0
    const link = createBridgeLink({
      transport: { request: (url, init) => answering.transport.request(url, init) },
      keys: { load: async () => identity, save: async (i) => void (identity = i) },
      deviceName: 'Brave extension',
      now: () => Date.now(),
      newId: () => `req${String(++n).padStart(8, '0')}`
    })
    await link.pair()
    installed.approve()
    await expect.poll(async () => (await link.state()).paired).toBe(true)

    answering = dev
    // A desktop this browser never met asks to pair; it does not claim the browser was removed.
    const first = await link.state()
    expect(first).toMatchObject({ definitive: true, paired: false })
    expect(first.removed).toBeUndefined()
    await link.pair()
    dev.approve()
    await expect.poll(async () => (await link.state()).paired).toBe(true)

    for (const desktop of [installed, dev, installed, dev]) {
      answering = desktop
      expect(await link.state()).toMatchObject({ definitive: true, paired: true })
    }
  })

  it('unpairs: Desktop no longer answers this browser, and the browser forgets the pairing', async () => {
    const w = await paired()
    await w.link.unpair()
    expect(await w.link.hasPairing()).toBe(false)
    expect(await w.link.state()).toMatchObject({ definitive: true, paired: false })
    expect((await w.link.state()).removed).toBeUndefined()
  })

  it('unpairs while Desktop is away: the pairing is still forgotten here', async () => {
    const w = await paired()
    w.fail('offline')
    await w.link.unpair()
    expect(await w.link.hasPairing()).toBe(false)
  })

  it('reports a definitive unpaired answer without keys even when Desktop is offline', async () => {
    const w = await world()
    w.fail('offline')
    expect(await w.link.state()).toMatchObject({ definitive: true, paired: false })
    w.fail(null)
    expect(await w.link.state()).toMatchObject({ definitive: true, paired: false })
  })

  it('reports a declined pairing', async () => {
    const w = await world({ approve: false })
    await w.link.pair()
    w.approve()
    await expect.poll(async () => (await w.link.state()).pairing).toBe('declined')
  })

  it('keeps its private key unreadable', async () => {
    const w = await paired()
    await expect(
      crypto.subtle.exportKey('jwk', w.identity()?.keyPair.privateKey as CryptoKey)
    ).rejects.toThrow()
  })

  it('requests task-selected tools while preserving the full catalog without a task', async () => {
    const w = await paired(PRO)
    expect((await w.link.tools()).map((tool) => tool.name)).toEqual([
      'notion_search',
      'mail_send',
      'web_use'
    ])
    expect((await w.link.tools('Use mail_send for this task')).map((tool) => tool.name)).toEqual([
      'mail_send'
    ])
  })

  it('syncs chats and tools, dropping malformed entries', async () => {
    const w = await paired()
    expect((await w.link.listConversations()).map((c) => c.title)).toEqual(['Trip notes'])
    expect((await w.link.tools()).map((t) => [t.name, t.source, t.connector])).toEqual([
      ['notion_search', 'connector', 'Notion'],
      ['mail_send', 'native', undefined],
      ['web_use', 'native', undefined]
    ])
    await w.link.putConversation({
      id: 'conv-abcdefgh',
      title: 'x',
      createdAt: 0,
      updatedAt: 0,
      origin: 'browser',
      turns: []
    })
    expect(w.pushed).toHaveLength(1)
  })

  it('a put the desktop refuses as a conflict rejects as one; other failures do not', async () => {
    const w = await paired()
    const conv = {
      id: 'conv-abcdefgh',
      title: 'Refused edit',
      createdAt: 0,
      updatedAt: 0,
      origin: 'browser' as const,
      turns: []
    }
    const refused = await w.link.putConversation(conv).catch((e: unknown) => e)
    expect(isConflict(refused)).toBe(true)
    const failed = await w.link
      .putConversation({ ...conv, title: 'Unwritable' })
      .catch((e: unknown) => e)
    expect(failed).toBeInstanceOf(Error)
    expect(isConflict(failed)).toBe(false)
  })

  it('changes a task role over the sealed link, and a refusal says why', async () => {
    const w = await paired()
    await w.link.setTaskRole('computer_use', 'grounding', 'synthetic-vision-model')
    expect(w.roles).toEqual([
      { task: 'computer_use', role: 'grounding', modelId: 'synthetic-vision-model' }
    ])
    expect(w.wire.join('\n')).not.toContain('synthetic-vision-model')
    await expect(
      w.link.setTaskRole('computer_use', 'grounding', 'synthetic-text-model')
    ).rejects.toThrow('That model cannot fill this role.')
    expect(
      await settled(w.link.setTaskRole('web_use', 'decision', 'synthetic-text-model'))
    ).toEqual({ ok: false, error: 'That model cannot fill this role.' })
    expect(
      await settled(w.link.setTaskRole('web_use', 'decision', 'synthetic-vision-model'))
    ).toEqual({ ok: true })
  })

  it('nothing private crosses the wire in the clear', async () => {
    const w = await paired(PRO)
    await w.link.putConversation({
      id: 'conv-abcdefgh',
      title: 'My secret plans',
      createdAt: 0,
      updatedAt: 0,
      origin: 'browser',
      turns: [{ role: 'user', content: 'top secret question' }]
    })
    await w.link.runTool('mail_send', { to: 'someone@example.test' })
    const all = w.wire.join('\n')
    expect(all).not.toContain('secret')
    expect(all).not.toContain('mail_send')
    expect(all).not.toContain('example.test')
  })

  it('respects Free: vault is denied as a Pro feature, native tools refuse', async () => {
    const w = await paired(FREE)
    expect(await w.link.vault({ id: 'v1', type: 'status' })).toEqual({
      id: 'v1',
      type: 'denied',
      reason: 'pro_required'
    })
    expect(await w.link.runTool('mail_send', {})).toEqual({
      ok: false,
      output: 'The browser extension needs Off Grid AI Pro on the desktop.'
    })
  })

  it('a Pro desktop that cannot answer for the vault yet asks for an update, not an upgrade', async () => {
    const w = await paired({ ...PRO, vault: false, tools: false })
    expect(await w.link.vault({ id: 'v1', type: 'status' })).toEqual({
      id: 'v1',
      type: 'denied',
      reason: 'vault_unavailable'
    })
    expect((await w.link.runTool('mail_send', {})).output).toMatch(/Update it/)
  })

  it('works with Pro: vault and native tools reach the desktop', async () => {
    const w = await paired(PRO)
    expect(await w.link.vault({ id: 'v1', type: 'status' })).toEqual({
      id: 'v1',
      type: 'status',
      state: 'unlocked'
    })
    expect(await w.link.runTool('mail_send', {})).toEqual({ ok: true, output: 'ran mail_send' })
    // web_use carries the chat's tab, so the desktop works there.
    expect(await w.link.runTool('web_use', { goal: 'x' }, 42)).toEqual({
      ok: true,
      output: 'ran web_use in tab 42'
    })
  })

  it('tells Desktop which vault item kinds it can show, so an older one gets none it cannot', async () => {
    const w = await paired(PRO)
    await w.link.vault({ id: 'v1', type: 'status' })
    expect(w.vaultKinds).toEqual([[...ENTRY_KINDS]])
    expect(ENTRY_KINDS).toContain('authenticator')
  })

  it('asks for the latest desktop task over the sealed link, and Free gets none', async () => {
    // web_use answers "started" at once: the agent waits on this for the result.
    const w = await paired(PRO)
    expect(await w.link.latestTask(1)).toEqual({
      taskId: 'task-1',
      status: 'running',
      summary: '',
      plan: ['Open the shop', 'Search for boots'],
      phase: 1,
      steps: ['opened the shop'],
      action: 'Typing boots'
    })
    expect(await w.link.latestTask(6_000_000_000_000)).toBeNull()
    expect(await (await paired(FREE)).link.latestTask(1)).toBeNull()
  })

  it('stops a desktop task it started, and says when it could not', async () => {
    const w = await paired(PRO)
    expect(await w.link.stopTask('task-1')).toBe(true)
    expect(await w.link.stopTask('other')).toBe(false)
    expect(await (await paired(FREE)).link.stopTask('task-1')).toBe(true)
  })

  it('reads and changes the desktop settings over the sealed link', async () => {
    const w = await paired()
    expect(await w.link.settings('voice')).toEqual({
      ttsEnabled: true,
      voice: 'af_heart',
      speed: 1
    })
    expect(await w.link.setSettings('voice', { voice: 'bm_george', speed: 1.5 })).toEqual({
      ttsEnabled: true,
      voice: 'bm_george',
      speed: 1.5
    })
    await expect(w.link.setSettings('voice', { voice: 'not a voice' })).rejects.toThrow()
  })

  it('watches the desktop settings and hears a change, not a timer', async () => {
    const w = await paired({ ...PRO, settingsWatch: true })
    const version = await w.link.watchSettings()
    expect(typeof version).toBe('number')

    let answered: number | null | undefined
    const waiting = w.link.watchSettings(version!).then((v) => (answered = v))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(answered).toBeUndefined()

    await w.link.setSettings('voice', { voice: 'bm_george' })
    await waiting
    expect(answered).toBeGreaterThan(version!)
  })

  it('never sends a settings watch to a desktop that does not announce it', async () => {
    // An older desktop answers an unknown method as unauthorized, which reads as a rejected pairing.
    const w = await paired(PRO)
    const before = w.urls.length
    expect(await w.link.watchSettings()).toBeNull()
    // Only the state read crossed the wire, and the browser is still paired.
    expect(w.urls.length - before).toBe(1)
    expect((await w.link.state()).paired).toBe(true)
  })

  it('before pairing: unpaired state, empty lists, vault says not paired', async () => {
    const w = await world()
    expect(await w.link.state()).toMatchObject({ definitive: true, paired: false })
    expect(await w.link.listConversations()).toEqual([])
    expect(await w.link.tools()).toEqual([])
    expect(await w.link.settings('tasks')).toBeNull()
    expect(await w.link.vault({ id: 'v1', type: 'status' })).toEqual({
      id: 'v1',
      type: 'status',
      state: 'not_paired'
    })
    expect(await w.link.vault({ id: 'v2', type: 'list' })).toEqual({
      id: 'v2',
      type: 'denied',
      reason: 'not_paired'
    })
    await expect(
      w.link.putConversation({
        id: 'conv-abcdefgh',
        title: '',
        createdAt: 0,
        updatedAt: 0,
        origin: 'browser',
        turns: []
      })
    ).rejects.toThrow()
  })

  it('the vault pairing request starts a real pairing', async () => {
    const w = await world()
    const res = await w.link.vault({ id: 'v1', type: 'pairingCode' })
    expect(res).toMatchObject({ id: 'v1', type: 'pairing' })
    expect((await w.link.state()).pairing).toBe('waiting')
  })

  it('refuses a desktop that speaks another protocol version', async () => {
    const link = createBridgeLink({
      transport: {
        request: async () => ({
          ok: true,
          status: 200,
          text: async () => '{"v":99,"publicKey":"x"}',
          async *stream() {}
        })
      },
      keys: { load: async () => null, save: async () => undefined },
      deviceName: 'x',
      now: Date.now,
      newId: () => 'req00000001'
    })
    await expect(link.pair()).rejects.toThrow(/cannot pair/)
  })

  it('reports when the desktop runs web tasks in this browser', async () => {
    const w = await paired({ ...PRO, browserTasks: true } as BridgeFeatures)
    expect((await w.link.state()).features?.browserTasks).toBe(true)
    const off = await paired(PRO)
    expect((await off.link.state()).features).not.toHaveProperty('browserTasks')
  })

  it('hands the live socket the same session key the RPC uses', async () => {
    const w = await paired()
    const store = { load: async () => w.identity(), save: async () => undefined }
    const creds = await linkCredentials(store)
    expect(creds?.deviceId).toBe('device000001')
    expect(creds?.key.algorithm).toMatchObject({ name: 'AES-GCM' })
    expect(
      await linkCredentials({ load: async () => null, save: async () => undefined })
    ).toBeNull()
  })
})

it('maps a chat 401 with an empty response to pairing or update copy', async () => {
  const link = createBridgeLink({
    transport: {
      request: async () => ({ ok: false, status: 401, text: async () => '', async *stream() {} })
    },
    keys: {
      load: async () => ({
        keyPair: await generateKeyPair(),
        deviceId: 'device000001',
        desktopKey: await import('../bridge/protocol').then(async (protocol) =>
          protocol.exportPublicKey((await generateKeyPair()).publicKey)
        )
      }),
      save: async () => undefined
    },
    deviceName: 'Test browser',
    now: Date.now,
    newId: () => 'request000001'
  })
  await expect(link.readChat('run00001', 0)).rejects.toThrow(ERROR_COPY.unauthorized)
})

describe('sealed model and audio transport', () => {
  it('sends all five methods only as ciphertext on extension/rpc', async () => {
    const w = await paired()
    w.urls.length = 0
    w.wire.length = 0
    await expect(w.link.modelInventory()).resolves.toMatchObject({ active: { voice: 'kokoro' } })
    await w.link.activateModel('stub-model', 'text')
    await expect(w.link.voices()).resolves.toContain('af_heart')
    await expect(
      w.link.transcribe('data:audio/webm;base64,c2VjcmV0LW1pYy1ieXRlcw==')
    ).resolves.toBe('what is on this page')
    await expect(w.link.speak('private answer', 'af_heart')).resolves.toMatch(
      /^data:audio\/wav;base64,/
    )
    expect(w.urls).toHaveLength(5)
    expect(w.urls.every((url) => url.endsWith('/extension/rpc'))).toBe(true)
    for (const raw of w.wire) {
      expect(Object.keys(JSON.parse(raw)).sort()).toEqual(['c', 'd', 'n', 'v'])
      expect(raw).not.toMatch(
        /private answer|af_heart|secret-mic-bytes|models.inventory|audio.transcribe|c2VjcmV0/
      )
    }
    expect(w.management.log).toEqual([
      'models.inventory {}',
      'models.activate {"id":"stub-model","kind":"text"}',
      'audio.voices {}',
      'audio.transcribe {"audio":"c2VjcmV0LW1pYy1ieXRlcw==","mimeType":"audio/webm"}',
      'audio.speak {"text":"private answer","voice":"af_heart"}'
    ])
  })
  it('refuses caps without any HTTP transport call', async () => {
    const w = await paired()
    w.urls.length = 0
    await expect(w.link.speak('x'.repeat(MAX_SPEAK_TEXT_CHARS + 1))).rejects.toThrow(
      'This answer is too long to read aloud.'
    )
    const audio = Buffer.alloc(MAX_TRANSCRIBE_AUDIO_BYTES + 1).toString('base64')
    await expect(w.link.transcribe(`data:audio/webm;base64,${audio}`)).rejects.toThrow(
      'That recording is too long to send. Keep it under about two minutes.'
    )
    expect(w.urls).toEqual([])
  })
})
