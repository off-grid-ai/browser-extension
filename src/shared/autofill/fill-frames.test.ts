import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { JSDOM } from 'jsdom'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { LoginItem } from '../vault/types'
import type { FillableElement } from './fields'
import { fillItem, topPageUrl, type FrameWindow } from './fill'
import type { FieldSnapshot } from './safety'

// Audit row 2: the frame rule must compare the frame with the page at the top of the tab, not
// with itself. Real frames here: a top page loads an <iframe> from a local server, either from
// its own origin or from another site (localhost vs 127.0.0.1 are different sites), and the
// fill runs against the frame's document exactly as the content script in that frame would.

const LOGIN_FORM =
  '<form><input autocomplete="username" name="u"><input type="password" name="p"></form>'

const login: LoginItem = {
  kind: 'login',
  title: 'Demo',
  urls: ['http://localhost'],
  username: 'demo@offgrid.test',
  password: 'correct-horse-battery'
}

// jsdom has no layout; every field counts as visible and unobstructed.
const snapshot = (el: FillableElement): FieldSnapshot => ({
  rect: { x: 10, y: 10, width: 200, height: 30 },
  viewport: { width: 1000, height: 800 },
  display: 'block',
  visibility: 'visible',
  effectiveOpacity: 1,
  elementAtCentreIsSelf: true,
  disabled: el.disabled,
  readOnly: false
})
const user = { trigger: 'user-action' as const, isTrusted: true, snapshot }

let server: Server
let port = 0
const open: JSDOM[] = []
const realEvent = globalThis.Event

beforeAll(async () => {
  server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html')
    res.end(req.url?.startsWith('/login') ? LOGIN_FORM : '<p>Checkout</p>')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  port = (server.address() as AddressInfo).port
})

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve))
})

afterEach(() => {
  globalThis.Event = realEvent
  for (const dom of open.splice(0)) {
    dom.window.close()
  }
})

/** A top page on localhost holding a login frame served from `frameHost`. */
async function framedLogin(frameHost: 'localhost' | '127.0.0.1'): Promise<JSDOM['window']> {
  const dom = await JSDOM.fromURL(`http://localhost:${port}/checkout`, { resources: 'usable' })
  open.push(dom)
  const doc = dom.window.document
  const iframe = doc.createElement('iframe')
  iframe.src = `http://${frameHost}:${port}/login`
  await new Promise((resolve) => {
    iframe.onload = resolve
    doc.body.append(iframe)
  })
  const frame = iframe.contentWindow as unknown as JSDOM['window']
  // The content script runs inside the frame, so its globals are the frame's.
  globalThis.Event = frame.Event
  return frame
}

const field = (win: JSDOM['window'], name: string) =>
  (win.document.querySelector(`[name=${name}]`) as HTMLInputElement).value

describe('autofill inside a frame', () => {
  it('refuses credentials to a frame from another site than the top page', async () => {
    const frame = await framedLogin('127.0.0.1')
    expect(frame.location.href).toContain('127.0.0.1')
    expect(fillItem(frame.document, login, user)).toEqual({
      ok: false,
      reason: 'cross_origin_frame'
    })
    expect(field(frame, 'u')).toBe('')
    expect(field(frame, 'p')).toBe('')
  })

  it('fills a frame from the same site as the top page', async () => {
    const frame = await framedLogin('localhost')
    expect(fillItem(frame.document, login, user)).toEqual({
      ok: true,
      filled: 2,
      formKind: 'login',
      origin: frame.location.origin
    })
    expect(field(frame, 'u')).toBe('demo@offgrid.test')
    expect(field(frame, 'p')).toBe('correct-horse-battery')
  })

  it('fills a top-level page, which is its own top', async () => {
    const dom = new JSDOM(LOGIN_FORM, { url: `http://localhost:${port}/login` })
    open.push(dom)
    globalThis.Event = dom.window.Event
    expect(fillItem(dom.window.document, login, user)).toMatchObject({ ok: true, filled: 2 })
  })
})

describe('topPageUrl', () => {
  const frameAt = (href: string, top: FrameWindow | null, ancestorOrigins?: string[]) =>
    ({ top, location: { href, ancestorOrigins } }) as FrameWindow

  /** A top window whose location cannot be read from the frame, as a browser enforces. */
  const crossOriginTop = {
    top: null,
    get location(): never {
      throw new Error('SecurityError: Blocked a frame from accessing a cross-origin frame.')
    }
  } as unknown as FrameWindow

  it('is the page itself at the top of the tab', () => {
    const self: { top: FrameWindow | null; location: { href: string } } = {
      top: null,
      location: { href: 'https://shop.test/b' }
    }
    self.top = self
    expect(topPageUrl(frameAt('https://shop.test/a', null))).toBe('https://shop.test/a')
    expect(topPageUrl(self)).toBe('https://shop.test/b')
  })

  it("reads a same-origin top's URL", () => {
    const top = frameAt('https://shop.test/checkout', null)
    expect(topPageUrl(frameAt('https://shop.test/frame', top))).toBe('https://shop.test/checkout')
  })

  it("falls back to the top's origin (Chrome ancestorOrigins) when the top is cross-origin", () => {
    const frame = frameAt('https://login.shop.test/frame', crossOriginTop, [
      'https://ads.example',
      'https://evil.example'
    ])
    expect(topPageUrl(frame)).toBe('https://evil.example/')
  })

  it('is empty, so nothing fills, when the top cannot be known', () => {
    // Firefox: no ancestorOrigins. An opaque top reports "null".
    expect(topPageUrl(frameAt('https://shop.test/frame', crossOriginTop))).toBe('')
    expect(topPageUrl(frameAt('https://shop.test/frame', crossOriginTop, []))).toBe('')
    expect(topPageUrl(frameAt('https://shop.test/frame', crossOriginTop, ['null']))).toBe('')
    expect(topPageUrl(null)).toBe('')
  })
})
