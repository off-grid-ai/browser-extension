// @vitest-environment jsdom
// The press guard: a page that owns every click at the window can no longer swallow a press on
// our buttons. The guard is installed first (as at document_start), the page's own window
// handler after it, and our button sits in a closed shadow root. jsdom has no layout, so the
// root's elementFromPoint is faked: our button covers x < 100.
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { guardPresses, installPressGuard, onPress } from './press-guard'

const pageSaw: string[] = []

beforeAll(() => {
  installPressGuard()
  // The page, after us: it owns every press at the window and stops the ones outside its app.
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
    window.addEventListener(
      type,
      (e) => {
        pageSaw.push(e.type)
        e.stopImmediatePropagation()
      },
      true
    )
  }
})

afterEach(() => {
  pageSaw.length = 0
  document.body.innerHTML = ''
})

/** One of our views: a closed root on the page with one button, guarded. */
function ourView(soft = false) {
  const host = document.body.appendChild(document.createElement('offgrid-vault'))
  const root = host.attachShadow({ mode: 'closed' })
  const button = root.appendChild(document.createElement('button'))
  button.setAttribute('aria-label', 'Fill from Off Grid AI vault')
  // What the vault's own handler does: only the person's press counts.
  const filled: Event[] = []
  const seen: Event[] = []
  onPress(button, (e) => {
    seen.push(e)
    if (e.isTrusted) {
      filled.push(e)
    }
  })
  Object.assign(root, {
    elementFromPoint: (x: number) => (x < 100 ? button : null)
  })
  guardPresses(host, root, soft)
  return { host, button, filled, seen }
}

/** A mouse press on the host at x, as the browser retargets one from inside a closed root. */
const press = (target: EventTarget, type: string, x = 10, detail = 1) => {
  const e = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    composed: true,
    clientX: x,
    clientY: 10,
    detail
  })
  target.dispatchEvent(e)
  return e
}

describe('the press guard', () => {
  it('runs the button under the pointer with the original event, and the page never sees it', () => {
    const { host, seen } = ourView()
    const e = press(host, 'click')
    expect(seen).toEqual([e])
    expect(pageSaw).toEqual([])
  })

  it("passes the press on as it came: a page's scripted press does not count as the person's", () => {
    const { host, filled, seen } = ourView()
    press(host, 'click')
    expect(seen).toHaveLength(1)
    expect(seen[0]!.isTrusted).toBe(false)
    expect(filled).toEqual([])
  })

  it('keeps the field focused on the way down and hides the whole press from the page', () => {
    const { host, seen } = ourView()
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
      expect(press(host, type).defaultPrevented).toBe(true)
    }
    expect(pageSaw).toEqual([])
    expect(seen).toEqual([])
  })

  it('runs nothing for a press beside our buttons', () => {
    const { host, seen } = ourView()
    press(host, 'click', 300)
    expect(seen).toEqual([])
    expect(pageSaw).toEqual([])
  })

  it('runs the focused button on a keyboard click (no position), and the page never sees it', () => {
    const { button, seen } = ourView()
    button.focus()
    button.click()
    expect(seen).toHaveLength(1)
    expect(pageSaw).toEqual([])
  })

  it('leaves a keyboard click with none of our buttons focused to the page', () => {
    const { host, seen } = ourView()
    press(host, 'click', 10, 0)
    expect(seen).toEqual([])
    expect(pageSaw).toEqual(['click'])
  })

  it("keeps the field focused for a soft view but leaves the press to the view's own handlers", () => {
    const { host, seen } = ourView(true)
    expect(press(host, 'mousedown').defaultPrevented).toBe(true)
    expect(press(host, 'click').defaultPrevented).toBe(false)
    expect(pageSaw).toEqual(['mousedown', 'click'])
    expect(seen).toEqual([])
  })

  it("leaves the page's own presses alone", () => {
    ourView()
    const theirs = document.body.appendChild(document.createElement('button'))
    const e = press(theirs, 'mousedown')
    expect(e.defaultPrevented).toBe(false)
    expect(pageSaw).toEqual(['mousedown'])
  })
})

describe('onPress', () => {
  it('keeps focus where it is on mousedown and runs on click', () => {
    // A button not on the page yet: only its own listeners hear it.
    const button = document.createElement('button')
    const ran: Event[] = []
    onPress(button, (e) => void ran.push(e))
    const down = new MouseEvent('mousedown', { cancelable: true })
    button.dispatchEvent(down)
    expect(down.defaultPrevented).toBe(true)
    expect(ran).toEqual([])
    button.click()
    expect(ran).toHaveLength(1)
  })
})
