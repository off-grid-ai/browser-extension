// A page with one box Scribe checks, for the in-page action tests. Scribe's own code runs for
// real: the actions, rewriter, chips, field adapters, fix history and the view model the
// controller paints (scribe-dom's viewFor). What is faked is only what jsdom or the test cannot
// have:
//   - the worker, behind webextension-polyfill (./scribe-desk.fixture.ts);
//   - layout (jsdom draws nothing, so every text run is one 16px line inside a 600x300 box);
//   - the browser's editing commands (insertText / insertHTML, as Chrome types them);
//   - the closed shadow root: the ui-library's Scribe components render into a plain host
//     here, so a test can press their buttons by accessible name.

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { vi } from 'vitest'
import { ImproveChip, ScribeRoot, SelectionChip } from '@offgrid/operator-ui/scribe'
import type { ScribeState } from '@shared/writing/contracts'
import type { Issue } from '@shared/writing/issue'
import { isLive, mergeIssues } from '@shared/writing/issue'
import { playDesk, type DeskScript } from './desk'
import {
  askWorker,
  ignoreKey,
  ignoreOnce,
  type ScribeContext
} from '../../../src/content/scribe-context'
import { createScribeActions, type ScribeActions } from '../../../src/content/scribe-actions'
import { fieldBox, measure, viewFor } from '../../../src/content/scribe-dom'
import { adapterFor } from '../../../src/content/scribe-fields'
import { createFixHistory } from '../../../src/content/scribe-undo'
import { CardBody, type ScribeView, type ViewModel } from '../../../src/content/scribe-view'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** One line of text, as the fake layout draws every run. */
export const LINE = { left: 10, top: 20, width: 80, height: 16 }
const BOX = { left: 0, top: 0, width: 600, height: 300, right: 600, bottom: 300, x: 0, y: 0 }

const asDomRect = (r: typeof LINE) =>
  ({ ...r, right: r.left + r.width, bottom: r.top + r.height, x: r.left, y: r.top }) as DOMRect

/** Lines the fake layout draws: on by default, off for a selection scrolled out of view. */
export const layout = { drawn: true }

/** Layout, contenteditable and editing commands, as a browser has them. Call once per file. */
export function installBrowserPage(): void {
  const lines = function (this: Element | Range) {
    return (layout.drawn ? [asDomRect(LINE)] : []) as unknown as DOMRectList
  }
  Element.prototype.getClientRects = lines
  Range.prototype.getClientRects = lines
  Object.defineProperty(HTMLElement.prototype, 'isContentEditable', {
    configurable: true,
    get(this: HTMLElement) {
      return this.closest('[contenteditable="true"]') !== null
    }
  })
  document.execCommand = ((command: string, _ui?: boolean, value = '') => {
    const active = document.activeElement
    if (command === 'insertText') {
      if (active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement) {
        active.setRangeText(value, active.selectionStart ?? 0, active.selectionEnd ?? 0, 'end')
      } else {
        const range = document.getSelection()!.getRangeAt(0)
        range.deleteContents()
        range.insertNode(document.createTextNode(value))
        active?.normalize()
      }
      active?.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
      return true
    }
    if (command === 'insertHTML') {
      const range = document.getSelection()!.getRangeAt(0)
      range.deleteContents()
      range.insertNode(range.createContextualFragment(value))
      active?.normalize()
      return true
    }
    return false
  }) as typeof document.execCommand
}

/** The accessible name: aria-label, else the visible text (aria-hidden parts left out). */
function nameOf(el: Element): string {
  const label = el.getAttribute('aria-label')
  if (label !== null) {
    return label
  }
  const copy = el.cloneNode(true) as Element
  copy.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove())
  return (copy.textContent ?? '').trim()
}

const SELECTOR: Record<string, string> = {
  button: 'button, [role="button"]',
  switch: '[role="switch"]'
}

/** The element with this role and accessible name, or null. */
export function byRole(root: ParentNode, role: string, name: string | RegExp): HTMLElement | null {
  const all = root.querySelectorAll<HTMLElement>(SELECTOR[role] ?? `[role="${role}"]`)
  return (
    Array.from(all).find((el) => {
      const n = nameOf(el)
      return typeof name === 'string' ? n === name : name.test(n)
    }) ?? null
  )
}

export interface Page {
  readonly el: HTMLTextAreaElement | HTMLInputElement | HTMLElement
  readonly ctx: ScribeContext
  readonly actions: ScribeActions
  /** Where Scribe's UI is drawn. */
  readonly ui: HTMLElement
  /** Links the view was asked to follow (offgrid://open). */
  readonly followed: string[]
  /** The box's text now. */
  text(): string
  find(role: string, name: string | RegExp): HTMLElement | null
  /** Press a button of Scribe's UI by its accessible name. */
  press(name: string | RegExp, role?: string): Promise<void>
  /** Let the clock run: worker replies land, streams read, timers fire. */
  settle(ms?: number): Promise<void>
  /** A key pressed in the box, as Scribe's window-level key handler sees it. */
  key(init: KeyboardEventInit, target?: EventTarget): Promise<KeyboardEvent>
  /** The person selects [start, end) with the mouse. */
  select(start: number, end: number): Promise<void>
  /** Put the caret at `at` in the box. */
  caret(at: number): void
}

const pages: Array<{ root: Root; alive: { on: boolean } }> = []

/** Unmount every page's UI: call in afterEach. */
export function closePages(): void {
  for (const p of pages.splice(0)) {
    p.alive.on = false
    act(() => p.root.unmount())
  }
  document.body.innerHTML = ''
  layout.drawn = true
}

function Overlay({ model }: { readonly model: ViewModel }) {
  const { card, chip, selection } = model
  return (
    <ScribeRoot injectStyles={false}>
      {chip && <ImproveChip {...chip.props} />}
      {selection && <SelectionChip {...selection.props} />}
      {card && <CardBody key={card.key} body={card.body} />}
    </ScribeRoot>
  )
}

const EMPTY: ViewModel = { badge: null, card: null, chip: null, selection: null }

/**
 * Open a page with a box: a textarea, a one-line input, or a rich editor (`html`). Scribe is on
 * here; the worker plays `script`, and the box's issues come from its check.
 */
export async function openPage(
  box: { textarea: string } | { input: string } | { html: string },
  script: DeskScript = {}
): Promise<Page> {
  playDesk(script)
  let el: HTMLTextAreaElement | HTMLInputElement | HTMLElement
  if ('html' in box) {
    el = document.createElement('div')
    el.setAttribute('contenteditable', 'true')
    el.innerHTML = box.html
  } else {
    const t = document.createElement('textarea' in box ? 'textarea' : 'input')
    t.value = 'textarea' in box ? box.textarea : box.input
    el = t
  }
  document.body.append(el)
  el.getBoundingClientRect = () => BOX as DOMRect
  el.focus()

  const ui = document.body.appendChild(document.createElement('div'))
  const root = createRoot(ui)
  const alive = { on: true }
  pages.push({ root, alive })
  let model = EMPTY
  let pressedAt = 0
  // Only the person's own presses count as a gesture; a page can only script untrusted ones.
  ui.addEventListener('pointerdown', (e) => (pressedAt = e.isTrusted ? Date.now() : pressedAt))
  const followed: string[] = []
  const view: ScribeView = {
    mirrorHost: () => ui,
    underline: () => undefined,
    render(next) {
      model = next
      if (alive.on) {
        root.render(<Overlay model={next} />)
      }
    },
    model: () => model,
    gesture: () => Date.now() - pressedAt < 1500,
    owns: (target) => target === ui,
    follow: (url) => {
      followed.push(url)
    }
  }

  const field = adapterFor(el, 'html' in box ? 'rich' : 'plain', () => ui)
  let actions: ScribeActions | null = null
  // The controller's check (scribe.ts): the worker's issues, less what the person ignored.
  const check = async () => {
    if (ctx.state?.state !== 'on') {
      ctx.issues = []
      ctx.draw()
      return
    }
    const text = field.text()
    const found = (await askWorker<Issue[]>({ type: 'scribe.check', text })) ?? []
    const kept = (i: Issue, word: string) =>
      isLive(i) && !ctx.ignored.has(ignoreKey(i, word)) && !ctx.ignored.has(ignoreOnce(i, word))
    ctx.issues = mergeIssues(found).filter((i) => kept(i, text.slice(i.start, i.end)))
    ctx.draw()
  }
  const ctx: ScribeContext = {
    field,
    lastField: field,
    view,
    history: createFixHistory(),
    state: null,
    issues: [],
    grammar: [],
    ignored: new Set(),
    drawn: [],
    hoverId: null,
    tone: null,
    modelLoading: false,
    card: null,
    chip: null,
    selection: null,
    refresh: () => {
      if (!ctx.state) {
        void askWorker<ScribeState>({ type: 'scribe.state' }).then((s) => {
          ctx.state = s
          return check()
        })
        return
      }
      void check()
    },
    draw: () => {
      if (!ctx.field) {
        view.render(EMPTY)
        return
      }
      const at = fieldBox(ctx.field.el)
      measure(ctx, at)
      view.render(viewFor(ctx, at, actions))
    }
  }
  actions = createScribeActions(ctx)

  const settle = (ms = 0) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms)
    })

  const page: Page = {
    el,
    ctx,
    actions,
    ui,
    followed,
    text: () => field.text(),
    find: (role, name) => byRole(ui, role, name),
    async press(name, role = 'button') {
      const target = byRole(ui, role, name)
      if (!target) {
        throw new Error(`No ${role} named ${String(name)} in Scribe's UI`)
      }
      await act(async () => target.click())
      await settle()
    },
    settle,
    async key(init, target = el) {
      const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
      Object.defineProperty(e, 'target', { value: target })
      await act(async () => actions!.onKey(e))
      await settle()
      return e
    },
    async select(start, end) {
      el.dispatchEvent(new Event('pointerdown', { bubbles: true }))
      if ('setSelectionRange' in el) {
        el.setSelectionRange(start, end)
      }
      document.dispatchEvent(new Event('selectionchange'))
      el.dispatchEvent(new Event('pointerup', { bubbles: true }))
      await settle(200)
    },
    caret(at) {
      if ('setSelectionRange' in el) {
        el.setSelectionRange(at, at)
      }
    }
  }
  ctx.refresh()
  await settle()
  return page
}

/** An issue as the worker's checker reports it, on the word `word` in `text`. */
export function issueOn(
  text: string,
  word: string,
  fix: Partial<Issue> & { replacements: readonly string[] }
): Issue {
  const start = text.indexOf(word)
  return {
    id: `${fix.rule ?? 'spell'}:${start}`,
    start,
    end: start + word.length,
    category: 'spelling',
    message: 'Spelling',
    rule: 'spell',
    ...fix
  }
}

/** Undo, as the person presses it here: jsdom's navigator is not a Mac's, so Ctrl+Z. */
export const UNDO: KeyboardEventInit = { key: 'z', ctrlKey: true }
