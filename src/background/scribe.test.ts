import { readFileSync } from 'node:fs'
import type Browser from 'webextension-polyfill'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PANEL_ROUTE_KEY } from '@shared/inline/panel-route'
import { WORD_LIST_PATH, type ScribeRequest } from '@shared/writing/contracts'
import { SCRIBE_FOCUSED, type WritingPanelRequest } from '@shared/writing/panel-contracts'
import { SCRIBE_OFF_SITES_KEY } from '@shared/writing/site-prefs'
import { panelBrowser } from '../../integration-tests/fixtures/browser/panel-browser'
import {
  memoryIndexedDB,
  startDesktop,
  type DesktopData
} from '../../integration-tests/fixtures/browser/worker-desktop'
import { WORD_LIST } from '../../vite.siblings'

// Outside the extension only: the browser (storage, tabs, scripting, the side panel), its fetch
// of the word list packed in the extension, IndexedDB (the bridge identity) and the desktop, the
// real bridge service on a local HTTP server. The worker's Scribe, its checker, the desktop link
// and transport run for real, paired the way a person pairs.
vi.mock('webextension-polyfill', async () => ({
  default: (await import('../../integration-tests/fixtures/browser/panel-browser')).panelBrowser
    .browser
}))

const PAGE = 'https://mail.example.com/compose'
const SITE = 'mail.example.com'
const PACKED = panelBrowser.browser.runtime.getURL('')
const network = globalThis.fetch
/** The in-memory browser's own answers, put back before each test that replaces one. */
const { query } = panelBrowser.browser.tabs
const { contains } = panelBrowser.browser.permissions
/** Whether Chrome's sidePanel.open refuses: it does outside a user gesture. */
let panelRefuses: boolean

/** A page frame as the browser reports it to the worker. */
const sender = (
  over: {
    [K in keyof Browser.Runtime.MessageSender]?: Browser.Runtime.MessageSender[K] | undefined
  } = {}
) =>
  ({ url: PAGE, tab: { id: 7, windowId: 3 }, frameId: 2, ...over }) as Browser.Runtime.MessageSender

/** Windows the side panel was opened in, by Chrome's sidePanel.open. */
let panelsOpened: number[]
/** What the desktop was asked for models: inventory reads and activations. */
let activated: Array<Record<string, unknown>>
let desk: Awaited<ReturnType<typeof startDesktop>>
let browser: Browser.Browser

const model = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  name: id.toUpperCase(),
  kind: 'text',
  tags: [],
  sizeBytes: 1,
  comingSoon: false,
  remote: false,
  vision: false,
  files: [],
  ...over
})

const inventory = (installed: string[]) => ({
  catalog: [model('small'), model('cloud', { remote: true })],
  installed,
  active: { text: null, image: null, computer_use: null, voice: null, transcription: null },
  activeIds: [],
  taskRoles: { tasks: [], badges: {} }
})

/** A Pro desktop with Scribe on and, unless told otherwise, one local chat model installed. */
function proDesktop(over: { installed?: string[]; activateFails?: boolean } = {}): DesktopData {
  return {
    features: () => ({
      pro: true,
      chats: true,
      tools: true,
      connectors: true,
      vault: true,
      writing: true
    }),
    media: async (method, params) => {
      if (method === 'models.inventory') return inventory(over.installed ?? ['small'])
      if (method === 'models.activate') {
        activated.push(params)
        if (over.activateFails) throw new Error('activate_failed')
        return { success: true }
      }
      throw new Error(`unexpected ${method}`)
    }
  }
}

/** A fresh worker on this desktop; paired unless told otherwise. */
async function worker(data: DesktopData = proDesktop(), { paired = true } = {}) {
  desk = await startDesktop(data)
  vi.resetModules()
  browser = (await import('webextension-polyfill')).default
  await desk.useAddress(browser.storage.local)
  const { desktop } = await import('./desktop')
  if (paired) {
    await desktop.pair()
    await expect.poll(async () => (await desktop.state()).paired).toBe(true)
  }
  return import('./scribe')
}

beforeEach(() => {
  panelBrowser.reset()
  panelsOpened = []
  panelRefuses = false
  Object.assign(panelBrowser.browser.tabs, { query })
  Object.assign(panelBrowser.browser.permissions, { contains })
  activated = []
  vi.stubGlobal('indexedDB', memoryIndexedDB())
  vi.stubGlobal('chrome', {
    sidePanel: {
      open: async ({ windowId }: { windowId: number }) => {
        if (panelRefuses)
          throw new Error('sidePanel.open() may only be called in response to a user gesture.')
        panelsOpened.push(windowId)
      }
    }
  })
  // The worker's fetch: its own packed files from the extension, everything else the network.
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url === `${PACKED}${WORD_LIST_PATH}`) return new Response(readFileSync(WORD_LIST, 'utf8'))
    return network(input, init)
  })
  // The browser window last focused; the in-memory browser has one, id 1.
  Object.assign(panelBrowser.browser.windows, { getLastFocused: async () => ({ id: 1 }) })
})
afterEach(async () => {
  vi.unstubAllGlobals()
  await desk?.close()
})

async function offSites(): Promise<unknown> {
  return (await browser.storage.local.get(SCRIBE_OFF_SITES_KEY))[SCRIBE_OFF_SITES_KEY]
}

describe("Scribe's state for a page", () => {
  it('is on with all-sites access when the paired desktop has Pro', async () => {
    const { handleScribe } = await worker()
    expect(await handleScribe({ type: 'scribe.state' }, sender())).toEqual({
      state: 'on',
      allSites: true
    })
    panelBrowser.page.allSites = false
    expect(await handleScribe({ type: 'scribe.state' }, sender())).toEqual({
      state: 'on',
      allSites: false
    })
    // A browser that cannot say: all-sites access is not assumed.
    Object.assign(panelBrowser.browser.permissions, {
      contains: async () => {
        throw new Error('permissions unavailable')
      }
    })
    expect(await handleScribe({ type: 'scribe.state' }, sender())).toEqual({
      state: 'on',
      allSites: false
    })
  })

  it('is away, not paired, before the browser pairs', async () => {
    const { handleScribe } = await worker(proDesktop(), { paired: false })
    expect(await handleScribe({ type: 'scribe.state' }, sender())).toEqual({
      state: 'away',
      reason: 'not_paired'
    })
  })

  it('is away for Pro when the desktop does not answer Scribe', async () => {
    const { handleScribe } = await worker({})
    expect(await handleScribe({ type: 'scribe.state' }, sender())).toEqual({
      state: 'away',
      reason: 'pro_required'
    })
  })

  it('is off, with nothing else answered, on a page that is not a web site', async () => {
    const { handleScribe } = await worker()
    const page = sender({ url: 'chrome://newtab/' })
    expect(await handleScribe({ type: 'scribe.state' }, page)).toEqual({ state: 'off' })
    expect(await handleScribe({ type: 'scribe.check', text: 'teh' }, page)).toBeNull()
    expect(
      await handleScribe({ type: 'scribe.siteOff', isTrusted: true }, sender({ url: '' }))
    ).toBeNull()
    // A frame the browser gives no URL for is no site either.
    expect(
      await handleScribe({ type: 'scribe.state' }, {} as Browser.Runtime.MessageSender)
    ).toEqual({ state: 'off' })
    expect(await offSites()).toBeUndefined()
  })
})

describe('the per-site switch', () => {
  it('turns Scribe off on this site from a real click and back on, kept in storage', async () => {
    const { handleScribe, handleWritingPanel } = await worker()
    await handleScribe({ type: 'scribe.siteOff', isTrusted: true }, sender())
    expect(await offSites()).toEqual([SITE])
    expect(await handleScribe({ type: 'scribe.state' }, sender())).toEqual({ state: 'off' })
    // Another site stays on.
    const other = sender({ url: 'https://docs.example.org/' })
    expect(await handleScribe({ type: 'scribe.state' }, other)).toMatchObject({ state: 'on' })

    await handleScribe({ type: 'scribe.siteOn', isTrusted: true }, sender())
    expect(await offSites()).toEqual([])
    expect(await handleScribe({ type: 'scribe.state' }, sender())).toMatchObject({ state: 'on' })

    // The Writing screen's "Turn on" does the same for the site it names.
    await handleScribe({ type: 'scribe.siteOff', isTrusted: true }, sender())
    expect(await handleWritingPanel({ type: 'writing.siteOn', site: SITE })).toBeNull()
    expect(await offSites()).toEqual([])
  })

  it('ignores a scripted click', async () => {
    const { handleScribe } = await worker()
    expect(await handleScribe({ type: 'scribe.siteOff', isTrusted: false }, sender())).toBeNull()
    expect(await offSites()).toBeUndefined()
  })
})

describe('checks and the desktop', () => {
  it("runs the live check in the worker's one checker", async () => {
    const { handleScribe } = await worker()
    const text = 'I saw teh cat.'
    const issues = (await handleScribe({ type: 'scribe.check', text }, sender())) as Array<{
      start: number
      end: number
      replacements: string[]
    }>
    const teh = issues.find((i) => text.slice(i.start, i.end) === 'teh')
    expect(teh?.replacements[0]).toBe('the')
  })

  it('teaches a word to the checker and the desktop, and takes it back', async () => {
    const { handleScribe } = await worker()
    const text = 'Please ask zorblaxx about it.'
    const flagged = async () =>
      (
        (await handleScribe({ type: 'scribe.check', text }, sender())) as Array<{
          start: number
          end: number
        }>
      ).some((i) => text.slice(i.start, i.end) === 'zorblaxx')
    expect(await flagged()).toBe(true)

    const before = desk.requests()
    expect(
      await handleScribe({ type: 'scribe.teach', word: 'zorblaxx', known: true }, sender())
    ).toBeNull()
    expect(await flagged()).toBe(false)
    // The desktop is told too, without the page waiting for it.
    await expect.poll(() => desk.requests()).toBeGreaterThan(before)

    await handleScribe({ type: 'scribe.teach', word: 'zorblaxx', known: false }, sender())
    expect(await flagged()).toBe(true)
  })

  it("answers grammar, tone and feedback from the desktop's writing calls", async () => {
    const { handleScribe, handleWritingPanel } = await worker()
    expect(await handleScribe({ type: 'scribe.grammar', text: 'It are fine.' }, sender())).toEqual({
      ok: true,
      issues: []
    })
    expect(await handleScribe({ type: 'scribe.tone', text: 'Do it now.' }, sender())).toEqual({
      ok: true,
      tone: null
    })
    const entry = {
      rule: 'spelling',
      category: 'spelling',
      original: 'teh',
      suggested: 'the',
      accepted: true
    } as const
    expect(await handleScribe({ type: 'scribe.feedback', ...entry }, sender())).toBeNull()
    expect(await handleWritingPanel({ type: 'writing.feedback', entry })).toBeNull()
  })

  it('says why a check failed when the browser is not paired', async () => {
    const { handleScribe } = await worker(proDesktop(), { paired: false })
    expect(await handleScribe({ type: 'scribe.grammar', text: 'It are fine.' }, sender())).toEqual({
      ok: false,
      reason: 'not_paired'
    })
  })

  it('warms the chat model and names the one Load model would load', async () => {
    const { handleScribe } = await worker()
    expect(await handleScribe({ type: 'scribe.warm' }, sender())).toBe(false)
    expect(await handleScribe({ type: 'scribe.modelToLoad' }, sender())).toEqual({
      id: 'small',
      name: 'SMALL'
    })
  })

  it('names no model when the desktop has none on this computer', async () => {
    const { handleScribe } = await worker(proDesktop({ installed: ['cloud'] }))
    expect(await handleScribe({ type: 'scribe.modelToLoad' }, sender())).toBeNull()
  })

  it('names and loads no model when the desktop cannot be asked', async () => {
    const { handleScribe } = await worker(proDesktop(), { paired: false })
    expect(await handleScribe({ type: 'scribe.modelToLoad' }, sender())).toBeNull()
    expect(await handleScribe({ type: 'scribe.loadModel', isTrusted: true }, sender())).toBe(false)
    expect(activated).toEqual([])
  })
})

describe('rewrites', () => {
  const call = { text: 'I saw teh cat.', action: 'improve', layout: 'keep' } as const

  it('says no model for a whole rewrite on a desktop with none, for the page and the panel', async () => {
    const { handleScribe, handleWritingPanel } = await worker()
    const noModel = { ok: false, reason: 'no_model' }
    expect(await handleScribe({ type: 'scribe.rewrite', ...call }, sender())).toEqual(noModel)
    expect(await handleWritingPanel({ type: 'writing.rewrite', ...call })).toEqual(noModel)
  })

  it('streams a version: start, read it whole, cancel', async () => {
    const { handleScribe } = await worker()
    const started = (await handleScribe({ type: 'scribe.rewriteStart', ...call }, sender())) as {
      id: string
    }
    expect(started).toEqual({ ok: true, id: expect.any(String) })
    expect(
      await handleScribe({ type: 'scribe.rewriteRead', id: started.id, from: 0 }, sender())
    ).toEqual({ text: 'I saw the cat.', length: 14, done: true, reset: false })
    expect(
      await handleScribe({ type: 'scribe.rewriteCancel', id: started.id }, sender())
    ).toBeNull()
  })

  it('streams a version for the Writing screen too', async () => {
    const { handleWritingPanel } = await worker()
    const started = (await handleWritingPanel({ type: 'writing.rewriteStart', ...call })) as {
      id: string
    }
    expect(started.id).toEqual(expect.any(String))
    expect(
      await handleWritingPanel({ type: 'writing.rewriteRead', id: started.id, from: 0 })
    ).toMatchObject({ text: 'I saw the cat.', done: true })
    expect(await handleWritingPanel({ type: 'writing.rewriteCancel', id: started.id })).toBeNull()
  })
})

describe('clicks in the card', () => {
  it("opens the panel in the click's window with the text to review and the frame to fix", async () => {
    const { handleScribe } = await worker()
    const review: ScribeRequest = {
      type: 'scribe.review',
      text: 'I saw teh cat.',
      markdown: 'I saw **teh** cat.',
      isTrusted: true
    }
    expect(await handleScribe(review, sender())).toBeNull()
    expect(panelsOpened).toEqual([3])
    const route = (await browser.storage.session.get(PANEL_ROUTE_KEY))[PANEL_ROUTE_KEY]
    expect(route).toMatchObject({
      view: 'writing',
      text: 'I saw teh cat.',
      markdown: 'I saw **teh** cat.',
      target: { tabId: 7, frameId: 2 }
    })
    // The top frame, when the browser names none.
    await handleScribe(review, sender({ frameId: undefined }))
    expect((await browser.storage.session.get(PANEL_ROUTE_KEY))[PANEL_ROUTE_KEY]).toMatchObject({
      target: { tabId: 7, frameId: 0 }
    })
  })

  it('opens the review with no frame to write back to when the browser names no tab', async () => {
    const { handleScribe } = await worker()
    const review: ScribeRequest = { type: 'scribe.review', text: 'Hello there.', isTrusted: true }
    await handleScribe(review, { url: PAGE } as Browser.Runtime.MessageSender)
    const route = (await browser.storage.session.get(PANEL_ROUTE_KEY))[PANEL_ROUTE_KEY]
    expect(route).toMatchObject({ view: 'writing', text: 'Hello there.' })
    expect(route).not.toHaveProperty('target')
    expect(route).not.toHaveProperty('markdown')
  })

  it('asks nothing for a scripted review, model load or desktop open', async () => {
    const { handleScribe } = await worker()
    for (const req of [
      { type: 'scribe.review', text: 'I saw teh cat.', isTrusted: false },
      { type: 'scribe.loadModel', isTrusted: false },
      { type: 'scribe.openDesktop', isTrusted: false }
    ] as ScribeRequest[]) {
      expect(await handleScribe(req, sender())).toBeNull()
    }
    expect(panelsOpened).toEqual([])
    expect(activated).toEqual([])
    expect(await browser.storage.session.get(PANEL_ROUTE_KEY)).toEqual({})
  })

  it("opens the panel's desktop screen from Open Off Grid", async () => {
    const { handleScribe } = await worker()
    await handleScribe({ type: 'scribe.openDesktop', isTrusted: true }, sender())
    expect(panelsOpened).toEqual([3])
  })

  it('still leaves the review for the panel when the browser refuses to open it', async () => {
    const { handleScribe } = await worker()
    panelRefuses = true
    const review: ScribeRequest = { type: 'scribe.review', text: 'Hello there.', isTrusted: true }
    expect(await handleScribe(review, sender())).toBeNull()
    expect(await handleScribe({ type: 'scribe.openDesktop', isTrusted: true }, sender())).toBeNull()
    expect(panelsOpened).toEqual([])
    const route = (await browser.storage.session.get(PANEL_ROUTE_KEY))[PANEL_ROUTE_KEY]
    expect(route).toMatchObject({ view: 'writing', text: 'Hello there.' })
  })

  it('loads the chat model on this computer from Load model', async () => {
    const { handleScribe } = await worker()
    expect(await handleScribe({ type: 'scribe.loadModel', isTrusted: true }, sender())).toBe(true)
    expect(activated).toEqual([{ id: 'small', kind: 'text' }])
  })

  it('reports Load model as not done when the desktop fails or has no model', async () => {
    const failing = await worker(proDesktop({ activateFails: true }))
    expect(
      await failing.handleScribe({ type: 'scribe.loadModel', isTrusted: true }, sender())
    ).toBe(false)
    await desk.close()
    const none = await worker(proDesktop({ installed: [] }))
    expect(await none.handleScribe({ type: 'scribe.loadModel', isTrusted: true }, sender())).toBe(
      false
    )
    expect(activated).toEqual([{ id: 'small', kind: 'text' }])
  })
})

describe("Scribe's bundle", () => {
  it('goes into the one frame that asked', async () => {
    const { handleScribe } = await worker()
    expect(await handleScribe({ type: 'scribe.load' }, sender())).toBeNull()
    expect(await handleScribe({ type: 'scribe.load' }, sender({ frameId: undefined }))).toBeNull()
    expect(panelBrowser.page.scripts).toEqual([
      { target: { tabId: 7, frameIds: [2] } },
      { target: { tabId: 7, frameIds: [0] } }
    ])
  })

  it('goes nowhere without a tab, and a refused injection is not an error', async () => {
    const { handleScribe } = await worker()
    expect(await handleScribe({ type: 'scribe.load' }, { url: PAGE } as never)).toBeNull()
    expect(panelBrowser.page.scripts).toEqual([])
    panelBrowser.page.script = () => {
      throw new Error('Cannot access contents of the page.')
    }
    expect(await handleScribe({ type: 'scribe.load' }, sender())).toBeNull()
  })
})

describe('the Writing screen', () => {
  it("merges the desktop's review with the live check", async () => {
    const { handleWritingPanel } = await worker()
    const text = 'I saw teh cat.'
    const result = (await handleWritingPanel({ type: 'writing.review', text })) as {
      ok: boolean
      score: number
      issues: Array<{ start: number; end: number; replacements: string[] }>
    }
    expect(result.ok).toBe(true)
    // Both found "teh": one issue, not two.
    const teh = result.issues.filter((i) => text.slice(i.start, i.end) === 'teh')
    expect(teh).toHaveLength(1)
    expect(teh[0]?.replacements).toContain('the')
  })

  it('refuses the review when the browser is not paired, rather than reviewing anyway', async () => {
    const { handleWritingPanel } = await worker(proDesktop(), { paired: false })
    expect(await handleWritingPanel({ type: 'writing.review', text: 'I saw teh cat.' })).toEqual({
      ok: false,
      reason: 'not_paired'
    })
  })

  it('reads the box the person is in on the active tab, with where to write back', async () => {
    const { handleScribe, handleWritingPanel } = await worker()
    panelBrowser.tabs.active = [{ id: 9, windowId: 1, active: true }]
    panelBrowser.page.answer = (_tab, req) =>
      (req as { type: string }).type === SCRIBE_FOCUSED
        ? { text: 'Dear team, teh plan.', site: SITE, span: { start: 11, end: 14 } }
        : null
    expect(await handleWritingPanel({ type: 'writing.focused' })).toEqual({
      text: 'Dear team, teh plan.',
      site: SITE,
      off: false,
      target: { tabId: 9, frameId: 0 },
      span: { start: 11, end: 14 }
    })
    // The content script went in first.
    expect(panelBrowser.page.scripts).toEqual([{ target: { tabId: 9, frameIds: [0] } }])

    // On a site Scribe is off on, the screen is told so.
    await handleScribe({ type: 'scribe.siteOff', isTrusted: true }, sender())
    expect(await handleWritingPanel({ type: 'writing.focused' })).toMatchObject({ off: true })
  })

  it('gives page text outside a box with nowhere to write back', async () => {
    const { handleWritingPanel } = await worker()
    panelBrowser.tabs.active = [{ id: 9, windowId: 1, active: true }]
    panelBrowser.page.answer = () => ({ text: 'Read this.', site: SITE, editable: false })
    expect(await handleWritingPanel({ type: 'writing.focused' })).toEqual({
      text: 'Read this.',
      site: SITE,
      off: false
    })
  })

  it('finds no box with no active tab, or a page that does not answer', async () => {
    const { handleWritingPanel } = await worker()
    expect(await handleWritingPanel({ type: 'writing.focused' })).toBeNull()
    // No last-focused window either: the current window's active tab.
    Object.assign(panelBrowser.browser.windows, {
      getLastFocused: async () => {
        throw new Error('No window')
      }
    })
    panelBrowser.tabs.active = [{ id: 9, windowId: 1, active: true }]
    expect(await handleWritingPanel({ type: 'writing.focused' })).toBeNull()
    expect(panelBrowser.page.messages).toEqual([{ tabId: 9, request: { type: SCRIBE_FOCUSED } }])
  })

  it('still asks a page the content script cannot be put into, and finds nothing if it fails', async () => {
    const { handleWritingPanel } = await worker()
    panelBrowser.tabs.active = [{ id: 9, windowId: 1, active: true }]
    panelBrowser.page.script = () => {
      throw new Error('Cannot access contents of the page.')
    }
    panelBrowser.page.answer = () => ({ text: 'Already here.', site: SITE })
    expect(await handleWritingPanel({ type: 'writing.focused' })).toMatchObject({
      text: 'Already here.',
      target: { tabId: 9, frameId: 0 }
    })
    Object.assign(panelBrowser.browser.tabs, {
      query: async () => {
        throw new Error('No tabs')
      }
    })
    expect(await handleWritingPanel({ type: 'writing.focused' })).toBeNull()
  })

  it("writes a fix into the page's field and returns the field as it is now", async () => {
    const { handleWritingPanel } = await worker()
    const change = { kind: 'span', start: 6, end: 9, expect: 'teh', text: 'the' } as const
    panelBrowser.page.answer = () => ({ ok: true, text: 'I saw the cat.' })
    const apply: WritingPanelRequest = {
      type: 'writing.apply',
      target: { tabId: 9, frameId: 0 },
      change
    }
    expect(await handleWritingPanel(apply)).toEqual({ ok: true, text: 'I saw the cat.' })
    expect(panelBrowser.page.messages).toEqual([
      { tabId: 9, request: { type: 'scribe.apply', change } }
    ])
  })

  it('says the field is gone when the page no longer answers', async () => {
    const { handleWritingPanel } = await worker()
    const apply: WritingPanelRequest = {
      type: 'writing.apply',
      target: { tabId: 9, frameId: 0 },
      change: { kind: 'all', expect: 'I saw teh cat.', text: 'I saw the cat.' }
    }
    expect(await handleWritingPanel(apply)).toEqual({ ok: false, reason: 'gone' })
  })
})
