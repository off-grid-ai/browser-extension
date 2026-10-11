// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import {
  extensionNames,
  foreignFrameCount,
  foreignFrameExtensions,
  foreignFrameIds,
  isForeignExtensionUrl,
  removeForeignFrames
} from './foreign-frames'

const OWN = 'a'.repeat(32)
const OTHER = 'hdokiejnpimakedhajhdlcegeplioahd'

describe('frame scan results', () => {
  it('combines frame ids, removes duplicates, and ignores absent or non-array results', () => {
    expect(
      foreignFrameIds([
        { result: [OTHER] },
        { result: [OTHER, OWN] },
        {},
        { result: null },
        { result: 1 }
      ])
    ).toEqual([OTHER, OWN])
    expect(foreignFrameIds([])).toEqual([])
  })

  it('adds removal counts and ignores absent or non-number results', () => {
    expect(
      foreignFrameCount([{ result: 2 }, { result: 0 }, { result: 3 }, {}, { result: '4' }])
    ).toBe(5)
    expect(foreignFrameCount([])).toBe(0)
  })
})

afterEach(() => {
  document.body.innerHTML = ''
  delete (globalThis as { chrome?: unknown }).chrome
})

describe('foreignFrameExtensions', () => {
  it("names other extensions' frames, including ones inside a closed shadow root", () => {
    // Found on a real sign-up page: Chrome dropped the debugger (target_closed) while no
    // extension frame was visible to the page.
    const host = document.createElement('div')
    const closed = host.attachShadow({ mode: 'closed' })
    closed.innerHTML = `<iframe src="chrome-extension://${OTHER}/menu.html"></iframe>`
    document.body.append(host)
    document.body.insertAdjacentHTML(
      'beforeend',
      `<iframe src="chrome-extension://${OWN}/ours.html"></iframe><iframe src="https://hcaptcha.test/x"></iframe>`
    )
    ;(globalThis as { chrome?: unknown }).chrome = {
      dom: { openOrClosedShadowRoot: (el: Element) => (el === host ? closed : el.shadowRoot) }
    }
    expect(foreignFrameExtensions(OWN)).toEqual([OTHER])
  })

  it('finds open shadow roots without the extension API, and nothing on a clean page', () => {
    expect(foreignFrameExtensions(OWN)).toEqual([])
    const host = document.createElement('div')
    host.attachShadow({ mode: 'open' }).innerHTML =
      `<embed src="chrome-extension://${OTHER}/x"><iframe src="chrome-extension://${OTHER}/y"></iframe>`
    document.body.append(host)
    expect(foreignFrameExtensions(OWN)).toEqual([OTHER])
  })
})

describe('extensionNames', () => {
  it('names the extensions people know, and gives the id for the rest', () => {
    expect(extensionNames(['hdokiejnpimakedhajhdlcegeplioahd', 'b'.repeat(32)])).toEqual([
      'LastPass',
      `extension ${'b'.repeat(32)}`
    ])
  })
})

describe('a shadow root that throws', () => {
  it('does not end the scan', () => {
    const host = document.createElement('div')
    const inner = host.attachShadow({ mode: 'open' })
    inner.innerHTML = `<iframe src="chrome-extension://${OTHER}/webclient-infield.html"></iframe>`
    const bad = document.createElement('span')
    document.body.append(bad, host)
    ;(globalThis as { chrome?: unknown }).chrome = {
      dom: {
        openOrClosedShadowRoot: (el: Element) => {
          if (el === bad) throw new Error('Unsupported element')
          return el.shadowRoot
        }
      }
    }
    expect(foreignFrameExtensions(OWN)).toEqual([OTHER])
  })
})

describe('removeForeignFrames', () => {
  it("removes other extensions' frames, closed shadow roots included, and keeps ours", () => {
    const host = document.createElement('div')
    const closed = host.attachShadow({ mode: 'closed' })
    closed.innerHTML = `<iframe src="chrome-extension://${OTHER}/webclient-infield.html"></iframe>`
    document.body.append(host)
    document.body.insertAdjacentHTML(
      'beforeend',
      `<iframe src="chrome-extension://${OWN}/ours.html"></iframe><iframe src="https://hcaptcha.test/x"></iframe><img src="chrome-extension://${OTHER}/icon.png">`
    )
    ;(globalThis as { chrome?: unknown }).chrome = {
      dom: { openOrClosedShadowRoot: (el: Element) => (el === host ? closed : el.shadowRoot) }
    }
    expect(removeForeignFrames(OWN)).toBe(1)
    expect(closed.querySelector('iframe')).toBeNull()
    expect(document.querySelectorAll('iframe')).toHaveLength(2)
    // An image is not a frame: Chrome does not refuse the debugger for it.
    expect(document.querySelector('img')).not.toBeNull()
  })

  it('knows a foreign extension URL from ours and from the web', () => {
    expect(isForeignExtensionUrl(`chrome-extension://${OTHER}/x.html`, OWN)).toBe(true)
    expect(isForeignExtensionUrl(`chrome-extension://${OWN}/x.html`, OWN)).toBe(false)
    expect(isForeignExtensionUrl('https://x.test', OWN)).toBe(false)
    expect(isForeignExtensionUrl(undefined, OWN)).toBe(false)
  })
})
