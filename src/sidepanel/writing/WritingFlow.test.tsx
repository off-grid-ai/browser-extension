// @vitest-environment jsdom
// The Writing screen as a person uses it: text typed or picked up from the page, Check, the
// review's issues accepted, ignored or taught, a rewrite streamed version by version, and the
// version replaced into the page or copied. Only the browser is fake: the in-memory panel
// browser, whose runtime.sendMessage plays the worker here. The worker parses each request
// with the real contract (shared/writing/panel-contracts.ts), answers as the desktop would, and
// writes changes into a fake page box. The clipboard is the other device boundary.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Learned } from '@offgrid/writing'
import { panelBrowser } from '../../../integration-tests/fixtures/browser/panel-browser'
import { envelope, type Request } from '@shared/messaging/contracts'
import type { WritingFailure } from '@shared/writing/contracts'
import { FAILURE_COPY, SCRIBE_COPY } from '@shared/writing/copy'
import type { ReviewResult } from '@shared/writing/desktop-calls'
import type { Issue } from '@shared/writing/issue'
import { markdownPlain } from '@shared/writing/markdown'
import {
  parseWritingPanelRequest,
  type ApplyResult,
  type FieldChange,
  type FocusedReply,
  type WritingPanelRequest
} from '@shared/writing/panel-contracts'
import { writingRouteFor, type FieldTarget, type WritingRoute } from '@shared/writing/review-route'
import { NO_SIGNALS, type Signals, type Span } from '@shared/writing/signals'
import { WritingScreen } from './WritingScreen'

vi.mock('webextension-polyfill', async () => ({
  default: (await import('../../../integration-tests/fixtures/browser/panel-browser')).panelBrowser
    .browser
}))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const NOW = 1_700_000_000_000
const TAB: FieldTarget = { tabId: 7, frameId: 0 }

// --- The desktop, as the worker reaches it ---------------------------------------------------

/** The words the desktop's checker flags, and its fix. */
const FLAGS: ReadonlyArray<readonly [string, string]> = [
  ['teh', 'the'],
  ['alot', 'a lot']
]

const desk = {
  reviewFails: null as WritingFailure | null,
  signals: NO_SIGNALS as Signals,
  /** What the desktop writes, one per started version. Absent: the text, rewritten. */
  versions: [] as string[],
  startFails: null as WritingFailure | null,
  readFails: null as WritingFailure | null,
  /** An older desktop: the version comes back whole, never streamed. */
  whole: false,
  /** Characters per read. */
  piece: Number.POSITIVE_INFINITY,
  learned: null as Learned | null,
  focused: null as FocusedReply | null | Promise<FocusedReply | null>
}

function reviewOf(text: string): ReviewResult {
  if (desk.reviewFails) {
    return { ok: false, reason: desk.reviewFails }
  }
  const issues: Issue[] = []
  for (const [word, fix] of FLAGS) {
    for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) {
      issues.push({
        id: `spell:${at}:${at + word.length}`,
        start: at,
        end: at + word.length,
        category: 'spelling',
        message: 'Possible spelling mistake',
        replacements: [fix],
        rule: 'spell'
      })
    }
  }
  const clean = issues.length === 0 && desk.signals === NO_SIGNALS
  return { ok: true, score: clean ? 100 : 80, clean, issues, signals: desk.signals }
}

const streams = new Map<string, string>()

// --- The page's box, as the content script writes into it ------------------------------------

const page = {
  text: '',
  markdown: undefined as string | undefined,
  /** The selection the panel works on, where it is now. */
  selected: undefined as Span | undefined
}

function applyToPage(change: FieldChange): ApplyResult {
  const start = change.kind === 'all' ? 0 : (change.start ?? 0)
  const end = change.kind === 'all' ? page.text.length : (change.end ?? page.text.length)
  if (page.text.slice(start, end) !== change.expect) {
    return { ok: false, reason: 'changed' }
  }
  const inserted = change.kind === 'formatted' ? markdownPlain(change.markdown) : change.text
  page.text = page.text.slice(0, start) + inserted + page.text.slice(end)
  if (change.kind === 'formatted') {
    page.markdown = change.start === undefined ? change.markdown : page.text
  } else if (page.markdown !== undefined) {
    page.markdown = page.text
  }
  if (page.selected) {
    const delta = inserted.length - (end - start)
    page.selected = { start: page.selected.start, end: page.selected.end + delta }
    const { start: s, end: e } = page.selected
    return {
      ok: true,
      text: page.text,
      span: {
        start: s,
        end: e,
        ...(page.markdown !== undefined ? { markdown: page.text.slice(s, e) } : {})
      }
    }
  }
  return {
    ok: true,
    text: page.text,
    ...(page.markdown !== undefined ? { markdown: page.markdown } : {})
  }
}

/** Every request the worker could not parse: the panel sent something outside the contract. */
let refused: unknown[] = []

function worker(raw: Request): unknown {
  const req = parseWritingPanelRequest(envelope(raw))
  if (!req) {
    refused.push(raw)
    return null
  }
  switch (req.type) {
    case 'writing.review':
      return reviewOf(req.text)
    case 'writing.rewriteStart': {
      if (desk.startFails) {
        return { ok: false, reason: desk.startFails }
      }
      const version = desk.versions.shift() ?? `${req.text} (rewritten)`
      if (desk.whole) {
        return { ok: true, whole: { ok: true, options: [version] } }
      }
      const id = `rw-${streams.size + 1}`
      streams.set(id, version)
      return { ok: true, id }
    }
    case 'writing.rewriteRead': {
      if (desk.readFails) {
        return { text: '', length: req.from, done: true, reset: false, failure: desk.readFails }
      }
      const version = streams.get(req.id) ?? ''
      const end = Math.min(version.length, req.from + desk.piece)
      return {
        text: version.slice(req.from, end),
        length: end,
        done: end >= version.length,
        reset: false
      }
    }
    case 'writing.rewriteCancel':
      return null
    case 'writing.focused':
      return desk.focused
    case 'writing.siteOn':
      return null
    case 'writing.feedback':
      return desk.learned
    case 'writing.apply':
      return applyToPage(req.change)
    default:
      return null
  }
}

/** The requests the panel sent the worker, of one type. */
function asked<T extends WritingPanelRequest['type']>(type: T) {
  return panelBrowser.worker
    .requests()
    .filter((r) => (r.type as string) === type) as unknown as Array<
    Extract<WritingPanelRequest, { type: T }>
  >
}

// --- The clipboard --------------------------------------------------------------------------

const clipboard = {
  items: [] as Array<Record<string, Blob>>,
  refuse: false
}
class FakeClipboardItem {
  constructor(readonly types: Record<string, Blob>) {}
}

// --- The screen ------------------------------------------------------------------------------

let root: Root
let host: HTMLDivElement
let mounted = false

beforeEach(() => {
  panelBrowser.reset()
  panelBrowser.worker.answer = worker
  refused = []
  streams.clear()
  Object.assign(desk, {
    reviewFails: null,
    signals: NO_SIGNALS,
    versions: [],
    startFails: null,
    readFails: null,
    whole: false,
    piece: Number.POSITIVE_INFINITY,
    learned: null,
    focused: null
  })
  Object.assign(page, { text: '', markdown: undefined, selected: undefined })
  clipboard.items = []
  clipboard.refuse = false
  vi.stubGlobal('ClipboardItem', FakeClipboardItem)
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      write: async (items: FakeClipboardItem[]) => {
        if (clipboard.refuse) {
          throw new Error('Document is not focused.')
        }
        clipboard.items.push(...items.map((i) => i.types))
      }
    }
  })
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  mounted = false
})

afterEach(() => {
  if (mounted) {
    act(() => root.unmount())
  }
  host.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  expect(refused).toEqual([])
})

/** Let the worker's replies land: a few rounds of promises, no clock. */
async function settle() {
  await act(async () => {
    for (let i = 0; i < 30; i++) {
      await Promise.resolve()
    }
  })
}

async function open(route: WritingRoute | null) {
  await act(async () => root.render(<WritingScreen route={route} onBack={() => undefined} />))
  mounted = true
  await settle()
}

async function close() {
  act(() => root.unmount())
  mounted = false
  await settle()
}

/** A route into the page's box, as the card's "Review all" or the right-click menu writes it. */
function routeTo(text: string, from: Parameters<typeof writingRouteFor>[2] = {}) {
  page.text = text
  page.markdown = from.markdown
  page.selected = from.span
  return writingRouteFor(from.span ? text.slice(from.span.start, from.span.end) : text, NOW, from)
}

/** Text a screen reader reads: aria-hidden parts (a key hint, a glint) left out. */
function spoken(el: Element): string {
  return [...el.childNodes]
    .map((n) =>
      n.nodeType === Node.TEXT_NODE
        ? (n.textContent ?? '')
        : (n as Element).getAttribute('aria-hidden') === 'true'
          ? ''
          : spoken(n as Element)
    )
    .join('')
}

const nameOf = (el: Element) => el.getAttribute('aria-label') ?? spoken(el).trim()

function buttons(name: string | RegExp, scope: ParentNode = host) {
  return [...scope.querySelectorAll<HTMLButtonElement>('button')].filter((b) =>
    typeof name === 'string' ? nameOf(b) === name : name.test(nameOf(b))
  )
}

function button(name: string | RegExp, scope: ParentNode = host) {
  const [found] = buttons(name, scope)
  if (!found) {
    throw new Error(`No button named ${String(name)}`)
  }
  return found
}

async function press(name: string | RegExp, scope: ParentNode = host) {
  const target = button(name, scope)
  await act(async () => target.click())
  await settle()
}

const textBox = () =>
  host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Text to check"]')

async function typeText(text: string) {
  const box = textBox()!
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
  await act(async () => {
    set.call(box, text)
    box.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

const review = () => host.querySelector('[aria-label="Writing review"]')
const picker = () => host.querySelector('[role="dialog"][aria-label="Rewrite"]')
/** The version shown: the one arriving, when the last one is still fading out before it. */
const version = () =>
  [...(picker()?.querySelectorAll('[aria-roledescription="version"]') ?? [])].at(-1) ?? null
/** The version in view once a flip has finished: the one it replaced has animated out. */
async function settledVersion(): Promise<string | null> {
  await vi.waitFor(() =>
    expect(picker()?.querySelectorAll('[aria-roledescription="version"]')).toHaveLength(1)
  )
  return version()?.getAttribute('aria-label') ?? null
}
/** The review's own count of what it found: the count is the behaviour, so its text is read. */
const found = () =>
  review()?.querySelector('[data-testid="scribe-review-summary"]')?.textContent?.trim() ?? ''
const statuses = () =>
  [...host.querySelectorAll('[role="status"]')].map((s) => s.textContent?.trim())
/** The issue rows in the review, by what they show. */
const rows = () => buttons(/./, review() ?? host).filter((b) => b.hasAttribute('aria-expanded'))

async function openIssue(original: string) {
  const row = rows().find((r) => r.textContent?.includes(original))
  if (!row) {
    throw new Error(`No issue for ${original}`)
  }
  await act(async () => row.click())
}

// --- Checking -------------------------------------------------------------------------------

describe('checking typed text', () => {
  it('reviews what was typed and lists each issue the desktop found', async () => {
    await open(null)
    expect(asked('writing.focused')).toHaveLength(1)
    expect(textBox()!.value).toBe('')
    await typeText('I think teh plan works alot.')
    await press('Check')
    expect(asked('writing.review').map((r) => r.text)).toEqual(['I think teh plan works alot.'])
    expect(rows().map((r) => r.textContent)).toEqual([
      expect.stringContaining('teh'),
      expect.stringContaining('alot')
    ])
  })

  it('accepting a fix with no page box fixes the text here and teaches the desktop', async () => {
    await open(null)
    await typeText('I think teh plan works.')
    await press('Check')
    await openIssue('teh')
    await press('Accept: the')
    expect(textBox()!.value).toBe('I think the plan works.')
    expect(rows()).toHaveLength(0)
    expect(asked('writing.apply')).toHaveLength(0)
    expect(asked('writing.feedback').map((r) => r.entry)).toEqual([
      { rule: 'spell', category: 'spelling', original: 'teh', suggested: 'the', accepted: true }
    ])
  })

  it('ignoring an issue drops it and tells the desktop nothing', async () => {
    await open(null)
    await typeText('teh plan works alot')
    await press('Check')
    await openIssue('alot')
    await press('Ignore')
    expect(found()).toBe('1 suggestion')
    expect(asked('writing.feedback')).toHaveLength(0)
    expect(textBox()!.value).toBe('teh plan works alot')
  })

  it('Wrong says what the desktop learned', async () => {
    desk.learned = { kind: 'term', term: 'teh' }
    await open(null)
    await typeText('teh plan')
    await press('Check')
    await openIssue('teh')
    await press("Wrong: don't flag this again")
    expect(asked('writing.feedback').map((r) => r.entry)).toEqual([
      { rule: 'spell', category: 'spelling', original: 'teh', suggested: 'the', accepted: false }
    ])
    // The card says what was learned: the word itself.
    expect(statuses().filter((s) => s?.includes('"teh"'))).toHaveLength(1)
  })

  it('Wrong with a muted rule says so; with no answer it keeps the word it taught', async () => {
    desk.learned = { kind: 'rule-muted', ruleId: 'spell' }
    await open(null)
    await typeText('teh plan alot')
    await press('Check')
    await openIssue('teh')
    const before = statuses().length
    await press("Wrong: don't flag this again")
    // A muted rule: the card says so, naming no word.
    expect(statuses()).toHaveLength(before + 1)
    expect(statuses().some((s) => s?.includes('"teh"'))).toBe(false)
    // With no answer, the card names the word it taught.
    desk.learned = null
    await openIssue('alot')
    await press("Wrong: don't flag this again")
    expect(statuses().filter((s) => s?.includes('"alot"'))).toHaveLength(1)
  })

  it('Fix all fixes every issue, then checks the fixed text again', async () => {
    await open(null)
    await typeText('teh plan works alot')
    await press('Check')
    await press(/^Fix all 2/)
    expect(textBox()!.value).toBe('the plan works a lot')
    expect(asked('writing.review').map((r) => r.text)).toEqual([
      'teh plan works alot',
      'the plan works a lot'
    ])
    expect(rows()).toHaveLength(0)
  })

  it('a review that cannot run says why', async () => {
    desk.reviewFails = 'offline'
    await open(null)
    await typeText('teh plan')
    await press('Check')
    expect(statuses()).toContain(FAILURE_COPY.offline)
    expect(rows()).toHaveLength(0)
  })

  it('with no worker the review never lands and the screen stays usable', async () => {
    panelBrowser.worker.answer = () => {
      throw new Error('Could not establish connection. Receiving end does not exist.')
    }
    await open(null)
    await typeText('teh plan')
    await press('Check')
    expect(rows()).toHaveLength(0)
    expect(button('Check').disabled).toBe(false)
  })

  it('Review again checks the text as it is now', async () => {
    await open(null)
    await typeText('teh plan')
    await press('Check')
    await typeText('the plan')
    await press('Review again')
    expect(asked('writing.review').map((r) => r.text)).toEqual(['teh plan', 'the plan'])
    expect(rows()).toHaveLength(0)
  })
})

// --- The page's box ---------------------------------------------------------------------------

describe('fixes written back into the page', () => {
  it('"Review all" checks the box at once and a fix goes into the page', async () => {
    await open(routeTo('I think teh plan works.', { target: TAB }))
    expect(asked('writing.focused')).toHaveLength(0)
    expect(asked('writing.review').map((r) => r.text)).toEqual(['I think teh plan works.'])
    await openIssue('teh')
    await press('Accept: the')
    expect(asked('writing.apply')).toEqual([
      {
        type: 'writing.apply',
        target: TAB,
        change: { kind: 'span', start: 8, end: 11, expect: 'teh', text: 'the' }
      }
    ])
    expect(page.text).toBe('I think the plan works.')
    expect(textBox()!.value).toBe('I think the plan works.')
    expect(asked('writing.feedback')).toHaveLength(1)
  })

  it('a box that changed under the review refuses the fix, and the panel says to check again', async () => {
    await open(routeTo('teh plan', { target: TAB }))
    page.text = 'a new plan'
    await openIssue('teh')
    const before = statuses().length
    await press('Accept: the')
    expect(page.text).toBe('a new plan')
    // Refused: a notice says so.
    expect(statuses()).toHaveLength(before + 1)
    expect(asked('writing.feedback')).toHaveLength(0)
    expect(rows()).toHaveLength(1)
  })

  it('Fix all stops at the first fix the page refuses', async () => {
    await open(routeTo('teh plan works alot', { target: TAB }))
    // The person edits the end of the box, where Fix all starts.
    page.text = 'teh plan works alto'
    const before = statuses().length
    await press(/^Fix all 2/)
    expect(asked('writing.apply')).toHaveLength(1)
    expect(page.text).toBe('teh plan works alto')
    expect(asked('writing.feedback')).toHaveLength(0)
    // Refused: a notice says so.
    expect(statuses()).toHaveLength(before + 1)
  })

  it('Fix all leaves alone a word the person changed in the page since the review', async () => {
    await open(routeTo('teh plan works alot', { target: TAB }))
    page.text = 'xyz plan works alot'
    await press(/^Fix all 2/)
    expect(page.text).toBe('xyz plan works a lot')
  })

  it('a selection is fixed in place, where it sits in the box', async () => {
    await open(routeTo('Intro. teh plan. Outro.', { target: TAB, span: { start: 7, end: 16 } }))
    expect(textBox()!.value).toBe('teh plan.')
    await openIssue('teh')
    await press('Accept: the')
    expect(asked('writing.apply')[0]!.change).toEqual({
      kind: 'span',
      start: 7,
      end: 10,
      expect: 'teh',
      text: 'the'
    })
    expect(page.text).toBe('Intro. the plan. Outro.')
    expect(textBox()!.value).toBe('the plan.')
  })

  it('a rich box shows formatted and keeps its Markdown after a fix', async () => {
    await open(routeTo('teh plan', { target: TAB, markdown: 'teh plan' }))
    expect(textBox()).toBeNull()
    expect(host.querySelector('[aria-label="Text in the page"]')?.textContent).toContain('teh plan')
    await openIssue('teh')
    await press('Accept: the')
    expect(host.querySelector('[aria-label="Text in the page"]')?.textContent).toContain('the plan')
  })

  it('a selection in a rich box is labelled as the selection and keeps its Markdown', async () => {
    await open(
      routeTo('One. teh two.', {
        target: TAB,
        markdown: 'One. teh two.',
        span: { start: 5, end: 13 }
      })
    )
    const shown = () => host.querySelector('[aria-label="Selected text in the page"]')
    expect(shown()?.textContent).toContain('teh two.')
    await openIssue('teh')
    await press('Accept: the')
    expect(page.text).toBe('One. the two.')
    expect(shown()?.textContent).toContain('the two.')
  })

  it('an empty route asks the desktop nothing', async () => {
    await open(writingRouteFor('', NOW))
    expect(asked('writing.review')).toHaveLength(0)
    expect(button('Check').disabled).toBe(true)
  })
})

describe('the box the person is in', () => {
  it('opened from the nav, picks up the focused box and checks it', async () => {
    page.text = 'teh plan'
    desk.focused = { text: 'teh plan', site: 'example.com', off: false, target: TAB }
    await open(null)
    expect(textBox()!.value).toBe('teh plan')
    expect(asked('writing.review').map((r) => r.text)).toEqual(['teh plan'])
    await openIssue('teh')
    await press('Accept: the')
    expect(page.text).toBe('the plan')
  })

  it('a rich focused box shows formatted', async () => {
    desk.focused = {
      text: 'A plan',
      markdown: '**A** plan',
      site: 'example.com',
      off: false,
      target: TAB
    }
    await open(null)
    expect(host.querySelector('[aria-label="Text in the page"]')?.textContent).toContain('A plan')
  })

  it('on a site Scribe is off, says so and checks only once turned back on', async () => {
    desk.focused = { text: 'teh plan', site: 'example.com', off: true }
    await open(null)
    // A notice names the site, with Turn on as its one action.
    expect(statuses().filter((s) => s?.includes('example.com'))).toHaveLength(1)
    expect(buttons('Turn on')).toHaveLength(1)
    expect(asked('writing.review')).toHaveLength(0)
    await press('Turn on')
    expect(asked('writing.siteOn')).toEqual([{ type: 'writing.siteOn', site: 'example.com' }])
    expect(asked('writing.review').map((r) => r.text)).toEqual(['teh plan'])
    expect(buttons('Turn on')).toHaveLength(0)
  })

  it('closed before the page answers, takes nothing from it', async () => {
    let answer: (reply: FocusedReply) => void = () => undefined
    desk.focused = new Promise<FocusedReply>((resolve) => (answer = resolve))
    await open(null)
    await close()
    answer({ text: 'teh plan', site: 'example.com', off: false })
    await settle()
    expect(asked('writing.review')).toHaveLength(0)
  })
})

// --- So what? and walls of text ------------------------------------------------------------------

describe('the review signals', () => {
  const SALES = 'Our tool has AI. Buy it.'

  it('"So what?" puts the benefit-first paragraph in place and checks again', async () => {
    desk.signals = {
      youWe: { you: 0, we: 1, ratio: 0, target: 2, meetsTarget: false },
      wallOfText: [],
      soWhat: [
        {
          span: [0, 16],
          claim: 'Our tool has AI.',
          why: 'What does the reader get?',
          rewrite: 'You finish in half the time.',
          paragraphSpan: [0, 24]
        }
      ]
    }
    await open(routeTo(SALES, { target: TAB }))
    expect(host.querySelector('[aria-label^="You 0, we 1"]')).not.toBeNull()
    desk.signals = NO_SIGNALS
    await press('Use: You finish in half the time.')
    expect(page.text).toBe('You finish in half the time.')
    expect(asked('writing.review').map((r) => r.text)).toEqual([
      SALES,
      'You finish in half the time.'
    ])
  })

  it('"Make a list" rewrites only that passage and Replace puts it back there', async () => {
    const text = 'Intro. Bring tents, food, water and maps.'
    desk.signals = {
      youWe: null,
      wallOfText: [
        { span: [7, text.length], reason: 'inline-list', words: 6, items: 4, suggest: 'structure' }
      ]
    }
    desk.versions = ['- tents\n- food']
    await open(routeTo(text, { target: TAB }))
    await press(/^Make a list: Bring tents/)
    expect(asked('writing.rewriteStart')).toEqual([
      expect.objectContaining({ text: 'Bring tents, food, water and maps.', action: 'structure' })
    ])
    expect(version()?.textContent).toContain('- tents')
    await press('Replace')
    expect(asked('writing.apply').at(-1)!.change).toEqual({
      kind: 'span',
      start: 7,
      end: text.length,
      expect: 'Bring tents, food, water and maps.',
      text: '- tents\n- food'
    })
    expect(page.text).toBe('Intro. - tents\n- food')
    expect(picker()).toBeNull()
  })

  it('in a rich box, "Make a list" goes back formatted over the passage', async () => {
    const text = 'Intro. Bring tents, food, water and maps.'
    desk.signals = {
      youWe: null,
      wallOfText: [
        { span: [7, text.length], reason: 'long-paragraph', words: 95, suggest: 'structure' }
      ]
    }
    desk.versions = ['- tents\n- food']
    await open(routeTo(text, { target: TAB, markdown: text }))
    await press(/^Make a list: Bring tents/)
    expect(asked('writing.rewriteStart')[0]).toMatchObject({ markdown: true })
    await press('Replace')
    expect(asked('writing.apply').at(-1)!.change).toEqual({
      kind: 'formatted',
      start: 7,
      end: text.length,
      expect: 'Bring tents, food, water and maps.',
      markdown: '- tents\n- food'
    })
  })

  it('turning Lay out off on a list asks for nothing and stops', async () => {
    const text = 'Intro. Bring tents, food, water and maps.'
    desk.signals = {
      youWe: null,
      wallOfText: [
        { span: [7, text.length], reason: 'long-paragraph', words: 95, suggest: 'structure' }
      ]
    }
    await open(routeTo(text, { target: TAB }))
    await press(/^Make a list: Bring tents/)
    const started = asked('writing.rewriteStart').length
    const layOut = picker()!.querySelector<HTMLButtonElement>('[role="switch"]')!
    expect(layOut.getAttribute('aria-checked')).toBe('true')
    await act(async () => layOut.click())
    await settle()
    expect(asked('writing.rewriteStart')).toHaveLength(started)
  })
})

// --- Rewrites ------------------------------------------------------------------------------------

describe('rewriting', () => {
  it('Rewrite draft streams one version, then Copy puts it on the clipboard formatted', async () => {
    desk.versions = ['A **clear** plan.']
    await open(null)
    await typeText('teh plan')
    await press(SCRIBE_COPY.rewrite)
    expect(asked('writing.rewriteStart')).toEqual([
      expect.objectContaining({ text: 'teh plan', action: 'improve', markdown: true })
    ])
    expect(version()?.getAttribute('aria-label')).toBe('Version 1 of 1')
    expect(version()?.textContent).toContain('clear')
    const before = statuses().length
    await press('Copy')
    expect(clipboard.items).toHaveLength(1)
    expect(await clipboard.items[0]!['text/plain']!.text()).toBe('A clear plan.')
    expect(await clipboard.items[0]!['text/html']!.text()).toContain('<strong>clear</strong>')
    // Copied: a notice says so, and the box is untouched.
    expect(statuses()).toHaveLength(before + 1)
    expect(textBox()!.value).toBe('teh plan')
  })

  it('a clipboard that refuses still leaves the version on screen', async () => {
    clipboard.refuse = true
    await open(null)
    await typeText('the plan')
    await press(SCRIBE_COPY.rewrite)
    await press('Copy')
    expect(clipboard.items).toHaveLength(0)
    expect(version()).not.toBeNull()
  })

  it('a version grows as it streams in, read after read', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    desk.versions = ['The plan works well.']
    desk.piece = 8
    await open(null)
    await typeText('the plan works')
    await press(SCRIBE_COPY.rewrite)
    expect(version()?.textContent).toBe('The plan')
    expect(version()?.getAttribute('aria-busy')).toBe('true')
    expect(button('Copy').disabled).toBe(true)
    await act(async () => vi.advanceTimersByTimeAsync(100))
    await settle()
    expect(version()?.textContent).toBe('The plan works w')
    await act(async () => vi.advanceTimersByTimeAsync(100))
    await settle()
    expect(version()?.textContent).toContain('The plan works well.')
    expect(version()?.getAttribute('aria-busy')).toBeNull()
    expect(button('Copy').disabled).toBe(false)
    expect(asked('writing.rewriteRead').map((r) => r.from)).toEqual([0, 8, 16])
  })

  it('Close mid-stream stops the version on the desktop and shuts the picker', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    desk.piece = 4
    await open(null)
    await typeText('the plan works')
    await press(SCRIBE_COPY.rewrite)
    expect(version()).not.toBeNull()
    await press('Close', picker()!)
    expect(asked('writing.rewriteCancel')).toEqual([{ type: 'writing.rewriteCancel', id: 'rw-1' }])
    expect(picker()).toBeNull()
    await act(async () => vi.advanceTimersByTimeAsync(100))
    await settle()
    expect(picker()).toBeNull()
  })

  it('leaving the screen mid-stream stops the version on the desktop', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    desk.piece = 4
    await open(null)
    await typeText('the plan works')
    await press(SCRIBE_COPY.rewrite)
    await close()
    expect(asked('writing.rewriteCancel')).toEqual([{ type: 'writing.rewriteCancel', id: 'rw-1' }])
  })

  it('Another version asks for one unlike those shown, up to three', async () => {
    desk.versions = ['First.', 'Second.', 'Third.']
    await open(null)
    await typeText('the plan')
    await press(SCRIBE_COPY.rewrite)
    await press('Another version')
    expect(asked('writing.rewriteStart')[1]).toMatchObject({ previous: ['First.'] })
    expect(version()?.getAttribute('aria-label')).toBe('Version 2 of 2')
    expect(version()?.textContent).toContain('Second.')
    await press('Another version')
    expect(asked('writing.rewriteStart')[2]).toMatchObject({ previous: ['First.', 'Second.'] })
    expect(version()?.getAttribute('aria-label')).toBe('Version 3 of 3')
    expect(buttons('Another version')).toHaveLength(0)
  })

  it('Previous and Next version flip between the versions, and Replace takes the one shown', async () => {
    desk.versions = ['First.', 'Second.']
    await open(routeTo('the plan', { target: TAB }))
    await press('Rewrite draft', review()!)
    await press('Another version')
    await press('Previous version')
    expect(await settledVersion()).toBe('Version 1 of 2')
    await press('Next version')
    expect(await settledVersion()).toBe('Version 2 of 2')
    await press('Previous version')
    expect(await settledVersion()).toBe('Version 1 of 2')
    await press('Replace')
    expect(page.text).toBe('First.')
  })

  it('a version that fails says why, and Rewrite draft tries again', async () => {
    desk.startFails = 'no_model'
    await open(null)
    await typeText('the plan')
    await press(SCRIBE_COPY.rewrite)
    expect(picker()).toBeNull()
    expect(statuses()).toContain(FAILURE_COPY.no_model)
    desk.startFails = null
    await press(SCRIBE_COPY.rewrite)
    expect(version()?.textContent).toContain('the plan (rewritten)')
    expect(statuses()).not.toContain(FAILURE_COPY.no_model)
  })

  it('a failed Another version keeps the versions already shown', async () => {
    desk.versions = ['First.']
    await open(null)
    await typeText('the plan')
    await press(SCRIBE_COPY.rewrite)
    desk.readFails = 'failed'
    await press('Another version')
    expect(version()?.getAttribute('aria-label')).toBe('Version 1 of 1')
    expect(statuses()).toContain(FAILURE_COPY.failed)
  })

  it('an older desktop answers the version whole', async () => {
    desk.whole = true
    desk.versions = ['Whole version.']
    await open(null)
    await typeText('the plan')
    await press(SCRIBE_COPY.rewrite)
    expect(version()?.textContent).toContain('Whole version.')
    expect(asked('writing.rewriteRead')).toHaveLength(0)
  })

  it('choosing a tone asks for a version in that tone', async () => {
    await open(null)
    await typeText('the plan')
    await press(SCRIBE_COPY.rewrite)
    const tones = picker()!.querySelector('[role="radiogroup"][aria-label="Tone"]')!
    await press('Formal', tones)
    expect(asked('writing.rewriteStart').at(-1)).toMatchObject({
      action: 'improve',
      tone: 'formal'
    })
  })

  it('Rewrite draft from the review replaces the whole box in the page and checks it again', async () => {
    desk.versions = ['The plan works.']
    await open(routeTo('teh plan', { target: TAB }))
    await press('Rewrite draft', review()!)
    expect(asked('writing.rewriteStart')[0]).not.toHaveProperty('markdown')
    await press('Replace')
    expect(asked('writing.apply')).toEqual([
      {
        type: 'writing.apply',
        target: TAB,
        change: { kind: 'all', expect: 'teh plan', text: 'The plan works.' }
      }
    ])
    expect(page.text).toBe('The plan works.')
    expect(textBox()!.value).toBe('The plan works.')
    expect(picker()).toBeNull()
    expect(asked('writing.review').at(-1)!.text).toBe('The plan works.')
  })

  it('a rich box gets its version back formatted', async () => {
    desk.versions = ['- one\n- two']
    await open(routeTo('one two', { target: TAB, markdown: 'one two' }))
    await press('Rewrite draft', review()!)
    await press('Replace')
    expect(asked('writing.apply')[0]!.change).toEqual({
      kind: 'formatted',
      expect: 'one two',
      markdown: '- one\n- two'
    })
    expect(page.markdown).toBe('- one\n- two')
  })

  it('a Replace the page refuses keeps the version and says to check again', async () => {
    await open(routeTo('the plan', { target: TAB }))
    page.text = 'edited meanwhile'
    await press('Rewrite draft', review()!)
    await press('Replace')
    expect(page.text).toBe('edited meanwhile')
    expect(version()).not.toBeNull()
    expect(statuses()).toContain('The text changed in the page. Check again.')
  })

  it('"Rewrite" from the right-click menu starts the rewrite at once, without a review', async () => {
    desk.versions = ['A sharper line.']
    await open(
      routeTo('Intro. a line. Outro.', { target: TAB, span: { start: 7, end: 14 }, rewrite: true })
    )
    expect(asked('writing.review')).toHaveLength(0)
    expect(asked('writing.rewriteStart')).toEqual([expect.objectContaining({ text: 'a line.' })])
    await press('Replace')
    expect(asked('writing.apply')[0]!.change).toEqual({
      kind: 'span',
      start: 7,
      end: 14,
      expect: 'a line.',
      text: 'A sharper line.'
    })
    expect(page.text).toBe('Intro. A sharper line. Outro.')
    expect(textBox()!.value).toBe('A sharper line.')
  })
})
