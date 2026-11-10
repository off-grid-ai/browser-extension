// @vitest-environment jsdom
// Scribe in a page, the way a person meets it: a box on the page, focus, typing, a pause, then
// the badge and the underlines. Scribe's own bundle (scribe-entry → scribe.ts, its DOM wiring,
// badge, actions and view) runs for real. Only the device boundary is faked:
//   - webextension-polyfill: the in-memory browser (integration-tests/fixtures/browser), whose
//     runtime.sendMessage plays the worker. The worker's checker is the real live engine with
//     the real word list; the desktop's grammar, tone and state replies are contract-shaped.
//   - the clock (fake timers), for the typing pause.
//   - layout jsdom lacks: element and range rects, ResizeObserver, isContentEditable.
// The UI mounts in a closed shadow root. The test keeps the root attachShadow returns, as the
// browser's DevTools would show it; the page's own scripts still cannot reach it.
import { readFileSync } from 'fs'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setEnglishDictionarySource } from '@offgrid/writing'
import { MESSAGE_SOURCE } from '@shared/messaging/contracts'
import type { GrammarResult, ScribeState, ToneResult } from '@shared/writing/contracts'
import { createLiveEngine, type WritingEngine } from '@shared/writing/engine'
import { GRAMMAR_PAUSE_MS, LOCAL_PAUSE_MS } from '@shared/writing/schedule'
import { WORD_LIST } from '../../vite.siblings'
import { panelBrowser } from '../../integration-tests/fixtures/browser/panel-browser'

const page = vi.hoisted(() => {
  type Listener = (raw: unknown) => unknown
  const listeners = new Set<Listener>()
  return {
    /** runtime.onMessage as the page's content script sees it: the worker's messages in. */
    onMessage: {
      addListener: (l: Listener) => void listeners.add(l),
      removeListener: (l: Listener) => void listeners.delete(l),
      hasListener: (l: Listener) => listeners.has(l)
    },
    /** The worker sends one message to this frame; the first listener's answer comes back. */
    deliver: (raw: unknown) => {
      for (const l of listeners) {
        const reply = l(raw)
        if (reply !== undefined) {
          return reply
        }
      }
      return undefined
    },
    reset: () => listeners.clear()
  }
})

vi.mock('webextension-polyfill', async () => {
  const { panelBrowser: b } = await import('../../integration-tests/fixtures/browser/panel-browser')
  return {
    default: { ...b.browser, runtime: { ...b.browser.runtime, onMessage: page.onMessage } }
  }
})

// ---- The device boundary: layout ------------------------------------------------------------

/** Where each laid-out box sits on screen. Everything else has no size, as in jsdom. */
const boxes = new WeakMap<Element, DOMRect>()
const CHAR = 8
const LINE = 16

function rectOf(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    width,
    height,
    x: left,
    y: top,
    right: left + width,
    bottom: top + height,
    toJSON: () => ({})
  } as DOMRect
}

/** A single-line monospace layout: a span's rect is its offset times a character's width. */
function textRect(node: Node, start: number, end: number): DOMRect {
  const field = (node instanceof Element ? node : node.parentElement)?.closest('[data-laid-out]')
  const box = field ? boxes.get(field)! : rectOf(0, 0, 0, 0)
  return rectOf(box.left + 4 + start * CHAR, box.top + 4, (end - start) * CHAR, LINE)
}

let resizeObservers: Array<() => void> = []

beforeAll(async () => {
  Object.defineProperty(HTMLElement.prototype, 'isContentEditable', {
    configurable: true,
    get(this: HTMLElement) {
      return this.closest('[contenteditable="true"]') !== null
    }
  })
  const plainRect = Element.prototype.getBoundingClientRect
  Element.prototype.getBoundingClientRect = function (this: Element) {
    return boxes.get(this) ?? plainRect.call(this)
  }
  // The plain field's mirror: each marked span is drawn at its offset in the mirror's text.
  Element.prototype.getClientRects = function (this: Element) {
    const mirror = this.parentElement
    if (!mirror) {
      return [] as unknown as DOMRectList
    }
    let start = 0
    for (const n of mirror.childNodes) {
      if (n === this) {
        break
      }
      start += n.textContent?.length ?? 0
    }
    const end = start + (this.textContent?.length ?? 0)
    const left = 14 + start * CHAR
    return [rectOf(left, 14, (end - start) * CHAR, LINE)] as unknown as DOMRectList
  }
  // A rich box's range: measured from the start of the box's text.
  Range.prototype.getClientRects = function (this: Range) {
    const root = (
      this.startContainer instanceof Element
        ? this.startContainer
        : this.startContainer.parentElement
    )?.closest('[data-laid-out]')
    if (!root) {
      return [] as unknown as DOMRectList
    }
    const pre = document.createRange()
    pre.setStart(root, 0)
    pre.setEnd(this.startContainer, this.startOffset)
    const start = pre.toString().length
    return [
      textRect(this.startContainer, start, start + this.toString().length)
    ] as unknown as DOMRectList
  }
  globalThis.ResizeObserver = class {
    private readonly cb: () => void
    constructor(cb: () => void) {
      this.cb = cb
    }
    observe() {
      resizeObservers.push(this.cb)
    }
    unobserve() {}
    disconnect() {
      resizeObservers = resizeObservers.filter((c) => c !== this.cb)
    }
  } as unknown as typeof ResizeObserver
  // jsdom has no editing: insertText as a browser does it, on the focused box.
  document.execCommand = ((command: string, _ui?: boolean, text = '') => {
    if (command !== 'insertText') {
      return false
    }
    const active = document.activeElement
    if (active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement) {
      active.setRangeText(text, active.selectionStart ?? 0, active.selectionEnd ?? 0, 'end')
    } else {
      const range = document.getSelection()!.getRangeAt(0)
      range.deleteContents()
      range.insertNode(document.createTextNode(text))
      active?.normalize()
    }
    active?.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
    return true
  }) as typeof document.execCommand
  // The UI's closed root, as attachShadow hands it back.
  const attach = Element.prototype.attachShadow
  Element.prototype.attachShadow = function (this: Element, init: ShadowRootInit) {
    const root = attach.call(this, init)
    if (this.localName === 'offgrid-scribe') {
      ui.push(root)
    }
    return root
  }
  setEnglishDictionarySource(async () => readFileSync(WORD_LIST, 'utf8'))
  engine = createLiveEngine()
  await engine.ready()
})

// ---- The worker -----------------------------------------------------------------------------

let engine: WritingEngine
let ui: ShadowRoot[] = []

const desktop = {
  state: { state: 'on', allSites: true } as ScribeState | null,
  grammar: { ok: true, issues: [] } as GrammarResult,
  tone: { ok: true, tone: null } as ToneResult,
  /** The worker is gone (the extension reloaded): every message is refused. */
  gone: false
}

type Sent = { type: string; text?: string; [k: string]: unknown }
const sent = (type?: string): Sent[] =>
  panelBrowser.worker
    .requests()
    .map((r) => r as unknown as Sent)
    .filter((r) => type === undefined || r.type === type)

function playWorker() {
  panelBrowser.worker.answer = (request) => {
    if (desktop.gone) {
      throw new Error('Could not establish connection. Receiving end does not exist.')
    }
    const r = request as unknown as Sent
    switch (r.type) {
      case 'scribe.state':
        return desktop.state
      case 'scribe.check':
        return engine.check(r.text!)
      case 'scribe.grammar':
        return desktop.grammar
      case 'scribe.tone':
        return desktop.tone
      case 'scribe.warm':
        return false
      case 'scribe.rewriteStart':
        return { ok: true, whole: { ok: true, options: ['A kinder version.'] } }
      default:
        return { ok: true }
    }
  }
}

// ---- A page per test ------------------------------------------------------------------------

/** Listeners Scribe put on the document and window, removed as a page unload would. */
let pageListeners: Array<[EventTarget, string, EventListenerOrEventListenerObject, unknown]> = []
const realAdd = EventTarget.prototype.addEventListener

// One clock for the file: React's scheduler keeps the timer functions it first saw, so a clock
// swapped between tests would leave it waiting on one nobody advances.
beforeAll(() => {
  vi.useFakeTimers()
})

// Load Scribe's module tree once up front (it only defines; the entry starts it), so the first
// test is not charged the cold transform and times out on a busy machine.
beforeAll(async () => {
  await import('./scribe')
}, 60_000)

afterAll(() => {
  vi.useRealTimers()
})

beforeEach(() => {
  vi.resetModules()
  panelBrowser.reset()
  page.reset()
  playWorker()
  desktop.state = { state: 'on', allSites: true }
  desktop.grammar = { ok: true, issues: [] }
  desktop.tone = { ok: true, tone: null }
  desktop.gone = false
  ui = []
  pageListeners = []
  history.replaceState(null, '', '/compose')
  EventTarget.prototype.addEventListener = function (
    this: EventTarget,
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | AddEventListenerOptions
  ) {
    if ((this === document || this === window) && listener) {
      pageListeners.push([this, type, listener, options])
    }
    realAdd.call(this, type, listener, options)
  }
})

afterEach(async () => {
  EventTarget.prototype.addEventListener = realAdd
  for (const [target, type, listener, options] of pageListeners) {
    target.removeEventListener(type, listener, options as boolean | EventListenerOptions)
  }
  for (const host of document.querySelectorAll('offgrid-scribe')) {
    host.remove()
  }
  const world = globalThis as Record<string, unknown>
  delete world.__offgridScribeReady
  delete world.__offgridScribeKeys
  document.body.innerHTML = ''
  // Let the unloaded page's last timers run out before the next page loads.
  await vi.advanceTimersByTimeAsync(10_000)
})

/** Scribe's bundle, injected into this frame as the worker does once a box is focused. */
async function injectScribe() {
  await import('./scribe-entry')
  await settle()
}

/** Let the pauses and the worker's replies pass, and the UI paint. */
async function settle(ms = GRAMMAR_PAUSE_MS + 100) {
  await vi.advanceTimersByTimeAsync(ms)
}

function textarea(value = '') {
  const el = document.createElement('textarea')
  el.setAttribute('aria-label', 'Message')
  el.dataset.laidOut = ''
  el.value = value
  document.body.append(el)
  boxes.set(el, rectOf(10, 10, 400, 120))
  return el
}

function editor(html: string) {
  const el = document.createElement('div')
  el.setAttribute('contenteditable', 'true')
  el.setAttribute('aria-label', 'Body')
  el.dataset.laidOut = ''
  el.innerHTML = html
  document.body.append(el)
  boxes.set(el, rectOf(10, 10, 400, 120))
  return el
}

/** The person types: the value changes and the box fires input, as a browser does. */
function type(el: HTMLTextAreaElement, value: string) {
  el.value = value
  el.setSelectionRange(value.length, value.length)
  el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
}

/** Scribe's UI as the person sees it. */
const scribeUi = () => ui[ui.length - 1]

/** A button's accessible name: its label, else its text. */
const nameOf = (el: Element) => el.getAttribute('aria-label') ?? el.textContent?.trim() ?? ''

/** A button in Scribe's UI by its accessible name. */
function button(name: string): HTMLButtonElement | null {
  const root = scribeUi()
  if (!root) {
    return null
  }
  return (
    [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => nameOf(b) === name) ?? null
  )
}

/** The open card (role dialog), by its accessible name. */
function card(): string | null {
  const el = scribeUi()?.querySelector('[role="dialog"]')
  return el ? nameOf(el) : null
}

/** The person presses a button in Scribe's UI. */
async function press(name: string) {
  const b = button(name)
  if (!b) {
    throw new Error(`No button "${name}" in Scribe's UI`)
  }
  b.click()
  await settle(500)
}

/** The badge's own button: the first button whose name is one of the badge's states. */
const badgeNames = [
  /^\d+ writing issues?$/,
  /^No issues$/,
  /^Off Grid AI isn't running$/,
  /^Scribe is off here$/,
  /^Grammar checks after download$/
]
function badge(): string | null {
  const root = scribeUi()
  const names = root
    ? [...root.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? '')
    : []
  return names.find((n) => badgeNames.some((re) => re.test(n))) ?? null
}

/** The person presses the badge, whatever it reads. */
async function pressBadge() {
  await press(badge() ?? 'badge')
}

/** The words underlined in the box, by the issue each line marks. */
function underlined(text: string): string[] {
  const root = scribeUi()
  if (!root) {
    return []
  }
  return [...root.querySelectorAll<HTMLElement>('[data-issue]')].map((n) => {
    const [, start, end] = (n.dataset.issue ?? '').split(':').slice(-3)
    return text.slice(Number(start), Number(end))
  })
}

// ---- Behaviour ------------------------------------------------------------------------------

/** A grammar-model issue, as the desktop returns it. */
const grammarIssue = (start: number, end: number, fix: string) => ({
  id: `grammar-model:${start}:${end}`,
  start,
  end,
  category: 'grammar' as const,
  message: 'Agreement',
  replacements: [fix],
  rule: 'grammar-model'
})

describe('typing in a box', () => {
  it('counts the misspellings on the badge and underlines each word after the pause', async () => {
    const box = textarea()
    await injectScribe()
    box.focus()
    await settle()
    expect(badge()).toBe('No issues')
    expect(underlined('')).toEqual([])

    type(box, 'I will recieve the files tomorow')
    // Before the pause nothing is checked.
    expect(sent('scribe.check').map((r) => r.text)).not.toContain(
      'I will recieve the files tomorow'
    )
    await settle(LOCAL_PAUSE_MS + 50)
    expect(sent('scribe.check').at(-1)?.text).toBe('I will recieve the files tomorow')
    expect(badge()).toBe('2 writing issues')
    expect(underlined(box.value).sort()).toEqual(['recieve', 'tomorow'])
  })

  it('checks the box the person was already in when Scribe arrived', async () => {
    const box = textarea('I think teh plan works')
    box.focus()
    await injectScribe()
    expect(sent('scribe.state')).toHaveLength(1)
    expect(badge()).toBe('1 writing issue')
    expect(underlined(box.value)).toEqual(['teh'])
  })

  it('sends only finished sentences to the grammar model and merges its marks', async () => {
    const box = textarea()
    await injectScribe()
    box.focus()
    await settle()
    desktop.grammar = { ok: true, issues: [grammarIssue(4, 8, 'plans')] }

    type(box, 'Our plan works. Then teh end')
    await settle()
    expect(sent('scribe.grammar').map((r) => r.text)).toEqual(['Our plan works.'])
    expect(badge()).toBe('2 writing issues')
    expect(underlined(box.value).sort()).toEqual(['plan', 'teh'])

    // The person rewords the flagged word: the model's old mark goes with it.
    desktop.grammar = { ok: true, issues: [] }
    type(box, 'Our idea works. Then teh end')
    await settle(LOCAL_PAUSE_MS + 50)
    expect(badge()).toBe('1 writing issue')
    expect(underlined(box.value)).toEqual(['teh'])
  })

  it('checks nothing while an IME is composing, then checks the composed text', async () => {
    const box = textarea()
    await injectScribe()
    box.focus()
    await settle()
    const before = sent('scribe.check').length

    box.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    type(box, 'I think teh')
    await settle()
    expect(sent('scribe.check')).toHaveLength(before)
    expect(badge()).toBe('No issues')

    box.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
    await settle()
    expect(sent('scribe.check').at(-1)?.text).toBe('I think teh')
    expect(badge()).toBe('1 writing issue')
  })

  it('underlines in a rich editor as the page changes its text', async () => {
    const box = editor('<p>I think</p>')
    await injectScribe()
    box.focus()
    await settle()
    expect(badge()).toBe('No issues')

    box.querySelector('p')!.append(' teh plan')
    await settle()
    expect(badge()).toBe('1 writing issue')
    expect(underlined(box.textContent ?? '')).toEqual(['teh'])
  })

  it('checks again when the page tidies the text while a check is out', async () => {
    const box = textarea()
    await injectScribe()
    box.focus()
    await settle()
    let tidied = false
    const answer = panelBrowser.worker.answer
    panelBrowser.worker.answer = (request) => {
      const r = request as unknown as Sent
      if (r.type === 'scribe.check' && r.text === 'I think teh plan' && !tidied) {
        tidied = true
        box.value = 'I think teh plan, recieve'
      }
      return answer(request)
    }
    type(box, 'I think teh plan')
    await settle()
    expect(tidied).toBe(true)
    expect(sent('scribe.check').at(-1)?.text).toBe('I think teh plan, recieve')
    expect(badge()).toBe('2 writing issues')
  })
})

describe('the Improve chip', () => {
  it('offers to improve a paragraph after a pause in typing, and steps aside on typing', async () => {
    const box = textarea()
    await injectScribe()
    box.focus()
    await settle()
    type(box, 'The plan works well. We ship it on Friday.')
    await settle(1000)
    expect(button('Improve paragraph')).toBeNull()

    await settle(1000)
    expect(button('Improve paragraph')).not.toBeNull()
    expect(sent('scribe.warm')).toHaveLength(1)

    type(box, 'The plan works well. We ship it on Friday. Then')
    await settle(500)
    expect(button('Improve paragraph')).toBeNull()
  })
})

describe('what the badge says', () => {
  it('draws only the box the person is in when they move on while a check is out', async () => {
    const first = textarea()
    const second = textarea('A clean line')
    await injectScribe()
    first.focus()
    await settle()
    const answer = panelBrowser.worker.answer
    panelBrowser.worker.answer = (request) => {
      const r = request as unknown as Sent
      if (r.type === 'scribe.check' && r.text === 'I think teh plan') {
        second.focus()
      }
      return answer(request)
    }
    type(first, 'I think teh plan')
    await settle()
    expect(sent('scribe.check').map((r) => r.text)).toContain('I think teh plan')
    expect(badge()).toBe('No issues')
    expect(underlined(first.value)).toEqual([])
  })

  it("says Off Grid AI isn't running when the desktop is away, and opens it on request", async () => {
    desktop.state = { state: 'away', reason: 'not_paired' }
    const box = textarea('I think teh plan')
    await injectScribe()
    box.focus()
    await settle()
    expect(badge()).toBe("Off Grid AI isn't running")
    // Away, nothing is checked and nothing is underlined.
    expect(sent('scribe.check')).toEqual([])
    expect(underlined(box.value)).toEqual([])

    await pressBadge()
    await press('Open Off Grid AI')
    // Never paired: the panel's pairing screen opens beside the app.
    expect(sent('scribe.openDesktop')).toHaveLength(1)
  })

  it('opens the app alone when it was paired but is not running', async () => {
    desktop.state = { state: 'away', reason: 'offline' }
    const box = textarea('Hello there')
    await injectScribe()
    box.focus()
    await settle()
    await pressBadge()
    await press('Open Off Grid AI')
    expect(sent('scribe.openDesktop')).toEqual([])
  })

  it('says Scribe is off here, and turning it on checks the box', async () => {
    desktop.state = { state: 'off' }
    const box = textarea('I think teh plan')
    await injectScribe()
    box.focus()
    await settle()
    expect(badge()).toBe('Scribe is off here')
    expect(underlined(box.value)).toEqual([])

    desktop.state = { state: 'on', allSites: true }
    await pressBadge()
    await press('Turn on')
    await settle()
    expect(sent('scribe.siteOn')).toHaveLength(1)
    expect(badge()).toBe('1 writing issue')
    expect(underlined(box.value)).toEqual(['teh'])
  })

  it('turns Scribe off on this site from a word card', async () => {
    const box = textarea('I think teh plan')
    await injectScribe()
    box.focus()
    await settle()
    await pressBadge()
    expect(card()).toMatch(/: teh$/)

    await press('Not on localhost')
    expect(sent('scribe.siteOff')).toHaveLength(1)
    expect(card()).toBeNull()
    expect(badge()).toBe('Scribe is off here')
    expect(underlined(box.value)).toEqual([])
  })

  it('says grammar checks wait for the download while the model downloads', async () => {
    desktop.grammar = { ok: false, reason: 'grammar_downloading' }
    const box = textarea('All done. I think teh plan')
    await injectScribe()
    box.focus()
    await settle()
    expect(badge()).toBe('Grammar checks after download')
  })

  it('draws no badge without Pro, and checks nothing', async () => {
    desktop.state = { state: 'away', reason: 'pro_required' }
    const box = textarea('I think teh plan')
    await injectScribe()
    box.focus()
    await settle()
    expect(button('No issues')).toBeNull()
    expect(badge()).toBeNull()
    expect(sent('scribe.check')).toEqual([])
  })

  it('draws nothing when the worker is gone', async () => {
    desktop.gone = true
    const box = textarea('I think teh plan')
    await injectScribe()
    box.focus()
    await settle()
    expect(badge()).toBeNull()
    expect(underlined(box.value)).toEqual([])
  })

  it('shows a harsh tone at once, and one tap asks for a softer version', async () => {
    const box = textarea('YOU ALWAYS break this. Fix it NOW!!!')
    await injectScribe()
    box.focus()
    await settle()
    // The instant reading is sure: the desktop is not asked.
    expect(sent('scribe.tone')).toEqual([])
    expect(button('Sounds harsh: soften')).not.toBeNull()

    await press('Sounds harsh: soften')
    const asked = sent('scribe.rewriteStart')
    expect(asked).toHaveLength(1)
    expect(asked[0]?.text).toBe('YOU ALWAYS break this. Fix it NOW!!!')
    expect(asked[0]?.tone).toBeTruthy()
  })

  it("shows the desktop model's tone when the instant reading is unsure", async () => {
    desktop.tone = {
      ok: true,
      tone: { label: 'harsh', harsh: true, confidence: 0.9, signals: [], source: 'llm' }
    }
    const box = textarea('Fix this now.')
    await injectScribe()
    box.focus()
    await settle()
    // The instant reading of this line is neutral at 0.5: the model is asked.
    expect(sent('scribe.tone').map((r) => r.text)).toEqual(['Fix this now.'])
    expect(button('Sounds neutral')).toBeNull()
    expect(button('Sounds harsh: soften')).not.toBeNull()
  })

  it('asks for every-site access on the first press, once', async () => {
    desktop.state = { state: 'on', allSites: false }
    const box = textarea('I think teh plan')
    await injectScribe()
    box.focus()
    await settle()

    await pressBadge()
    const frame = scribeUi()!.querySelector('iframe')
    expect(frame?.title).toBe('Off Grid AI writing')
    expect(frame?.src).toBe('chrome-extension://offgrid-test/src/scribe-access/index.html')
    expect(await panelBrowser.browser.storage.local.get('offgrid.scribe.access-asked.v1')).toEqual({
      'offgrid.scribe.access-asked.v1': true
    })

    // A press with a card open puts it away; the next opens the first word, not the ask again.
    await pressBadge()
    expect(scribeUi()!.querySelector('iframe')).toBeNull()
    await pressBadge()
    expect(card()).toMatch(/: teh$/)
  })

  it('does not ask for access again once it was asked on this browser', async () => {
    desktop.state = { state: 'on', allSites: false }
    await panelBrowser.browser.storage.local.set({ 'offgrid.scribe.access-asked.v1': true })
    const box = textarea('I think teh plan')
    await injectScribe()
    box.focus()
    await settle()
    await pressBadge()
    expect(scribeUi()!.querySelector('iframe')).toBeNull()
    expect(card()).toMatch(/: teh$/)
  })

  it('offers a rewrite from the badge when there is nothing to fix', async () => {
    const box = textarea('The plan works well.')
    await injectScribe()
    box.focus()
    await settle()
    expect(badge()).toBe('No issues')

    await pressBadge()
    expect(sent('scribe.rewriteStart').map((r) => r.text)).toEqual(['The plan works well.'])
  })
})

describe('fixing a word', () => {
  it('opens the first word from the badge and writes the fix into the box', async () => {
    const box = textarea('I will recieve it tomorow')
    await injectScribe()
    box.focus()
    await settle()
    expect(badge()).toBe('2 writing issues')

    await pressBadge()
    expect(card()).toMatch(/: recieve$/)
    await press('Accept: receive')
    await settle()
    expect(box.value).toBe('I will receive it tomorow')
    expect(sent('scribe.feedback')).toEqual([
      expect.objectContaining({ original: 'recieve', suggested: 'receive', accepted: true })
    ])
    expect(card()).toBeNull()
    expect(badge()).toBe('1 writing issue')
    expect(underlined(box.value)).toEqual(['tomorow'])
  })

  it('opens a word card when the pointer rests on its underline', async () => {
    const box = textarea('I think teh plan')
    await injectScribe()
    // Nothing drawn yet: the pointer opens nothing.
    document.dispatchEvent(new MouseEvent('mousemove', { clientX: 90, clientY: 20 }))
    await settle(300)
    expect(card()).toBeNull()
    box.focus()
    await settle()
    expect(card()).toBeNull()

    // "teh" is drawn from offset 8: 14 + 8 * 8 = 78px, 24px wide, on the line at 14px.
    document.dispatchEvent(new MouseEvent('mousemove', { clientX: 90, clientY: 20 }))
    await settle(300)
    expect(card()).toMatch(/: teh$/)

    // The pointer moves off every word: the card stays until put away.
    document.dispatchEvent(new MouseEvent('mousemove', { clientX: 300, clientY: 100 }))
    await settle(300)
    expect(card()).toMatch(/: teh$/)
  })

  it('opens a word card on a click in the word, and puts it away on a click elsewhere', async () => {
    const box = textarea('I think teh plan')
    await injectScribe()
    box.focus()
    await settle()

    box.setSelectionRange(9, 9)
    box.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
    await settle(50)
    expect(card()).toMatch(/: teh$/)

    box.setSelectionRange(2, 2)
    box.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
    await settle(500)
    expect(card()).toBeNull()
  })

  it('puts a word card away when the person types again', async () => {
    const box = textarea('I think teh plan')
    await injectScribe()
    box.focus()
    await settle()
    await pressBadge()
    expect(card()).toMatch(/: teh$/)

    type(box, 'I think teh plan is')
    await settle(500)
    expect(card()).toBeNull()
  })

  it('accepts the open card with Tab, from the field', async () => {
    const { watchForScribe } = await import('./scribe-loader')
    watchForScribe()
    const box = textarea('I think teh plan')
    box.focus()
    await injectScribe()
    await pressBadge()
    expect(card()).toMatch(/: teh$/)

    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    box.dispatchEvent(tab)
    expect(tab.defaultPrevented).toBe(true)
    await settle()
    expect(box.value).toBe('I think the plan')
    expect(badge()).toBe('No issues')
  })
})

describe('focus', () => {
  it('puts the badge away when focus leaves the box, and back when it returns', async () => {
    const box = textarea('I think teh plan')
    const send = document.createElement('button')
    send.textContent = 'Send'
    document.body.append(send)
    await injectScribe()
    box.focus()
    await settle()
    expect(badge()).toBe('1 writing issue')

    send.focus()
    await settle(50)
    expect(badge()).toBeNull()
    expect(underlined(box.value)).toEqual([])

    box.focus()
    await settle()
    expect(badge()).toBe('1 writing issue')
  })

  it('moves to the next box the person focuses', async () => {
    const first = textarea('I think teh plan')
    const second = textarea('A clean line')
    await injectScribe()
    first.focus()
    await settle()
    expect(badge()).toBe('1 writing issue')

    second.focus()
    await settle()
    expect(badge()).toBe('No issues')
    expect(sent('scribe.check').at(-1)?.text).toBe('A clean line')
  })

  it('never checks a password or card field', async () => {
    const password = document.createElement('input')
    password.type = 'password'
    const cardNumber = document.createElement('input')
    cardNumber.setAttribute('autocomplete', 'cc-number')
    document.body.append(password, cardNumber)
    await injectScribe()
    password.focus()
    await settle()
    cardNumber.value = 'teh'
    cardNumber.focus()
    cardNumber.dispatchEvent(new InputEvent('input', { bubbles: true }))
    await settle()
    expect(sent('scribe.state')).toEqual([])
    expect(sent('scribe.check')).toEqual([])
    expect(badge()).toBeNull()
  })

  it('draws no badge on a box too small for one, or one taken off the page', async () => {
    const box = textarea('I think teh plan')
    await injectScribe()
    box.focus()
    await settle()
    expect(badge()).toBe('1 writing issue')

    boxes.set(box, rectOf(10, 10, 30, 12))
    resizeObservers.forEach((cb) => cb())
    await settle(50)
    expect(badge()).toBeNull()

    boxes.set(box, rectOf(10, 10, 400, 120))
    window.dispatchEvent(new Event('resize'))
    await settle(50)
    expect(badge()).toBe('1 writing issue')

    box.remove()
    window.dispatchEvent(new Event('scroll'))
    await settle(50)
    expect(badge()).toBeNull()
  })
})

describe('the side panel writing back', () => {
  const apply = (change: unknown) =>
    page.deliver({ source: MESSAGE_SOURCE, payload: { type: 'scribe.apply', change } })

  it("writes the review's fix into the box it read", async () => {
    const box = textarea('I think teh plan')
    await injectScribe()
    box.focus()
    await settle()

    const reply = await apply({ kind: 'span', start: 8, end: 11, expect: 'teh', text: 'the' })
    expect(reply).toMatchObject({ source: MESSAGE_SOURCE, payload: { ok: true } })
    expect(box.value).toBe('I think the plan')
    await settle()
    expect(badge()).toBe('No issues')
  })

  it('refuses a fix for text that changed, and ignores other messages', async () => {
    const box = textarea('I think teh plan')
    await injectScribe()
    box.focus()
    await settle()

    const reply = await apply({ kind: 'span', start: 8, end: 11, expect: 'tho', text: 'the' })
    expect(reply).toMatchObject({ payload: { ok: false, reason: 'changed' } })
    expect(box.value).toBe('I think teh plan')
    expect(page.deliver({ source: MESSAGE_SOURCE, payload: { type: 'scribe.focused' } })).toBe(
      undefined
    )
  })

  it('answers gone before Scribe has run in the frame', async () => {
    const { applyScribeChange } = await import('./scribe')
    expect(applyScribeChange({ kind: 'all', expect: '', text: 'x' })).toEqual({
      ok: false,
      reason: 'gone'
    })
  })
})

describe("Scribe's bundle and its loader", () => {
  it('runs once in a frame, however often the worker injects it', async () => {
    const box = textarea('I think teh plan')
    await injectScribe()
    vi.resetModules()
    await injectScribe()
    box.focus()
    await settle()
    expect(document.querySelectorAll('offgrid-scribe')).toHaveLength(1)
    expect(sent('scribe.state')).toHaveLength(1)
  })

  it('asks the worker for Scribe once, on the first box Scribe checks', async () => {
    const password = document.createElement('input')
    password.type = 'password'
    document.body.append(password)
    const first = textarea()
    const second = textarea()
    const { watchForScribe } = await import('./scribe-loader')
    watchForScribe()
    expect(sent('scribe.load')).toEqual([])

    password.focus()
    await settle(0)
    expect(sent('scribe.load')).toEqual([])

    first.focus()
    second.focus()
    await settle(0)
    expect(sent('scribe.load')).toHaveLength(1)
  })

  it('asks at once for a box already focused, and survives a worker that is gone', async () => {
    desktop.gone = true
    textarea().focus()
    const { watchForScribe } = await import('./scribe-loader')
    watchForScribe()
    await settle(0)
    expect(sent('scribe.load')).toHaveLength(1)
  })
})
