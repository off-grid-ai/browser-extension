// The suggested-password section of the in-field menu, and the save offer card. DOM only:
// what to show comes from ./inline-suggest.ts, the words from shared/inline/view-model.ts.
// Every control is a button, so a press works through the press guard and from the keyboard.

import type { SuggestPrefs } from '@shared/inline/suggest'
import { SAVE_COPY, SUGGEST_COPY } from '@shared/inline/view-model'

export type SuggestAction =
  | 'fill'
  | 'copy'
  | 'regenerate'
  | 'customize'
  | 'viewSaved'
  | 'shorter'
  | 'longer'
  | 'symbols'
  | 'digits'
  | 'upper'

/** What the suggestion shows now. The password lives only here and in the closed shadow root. */
export interface SuggestContent {
  readonly password: string
  readonly prefs: SuggestPrefs
  readonly customizing: boolean
  readonly copied: boolean
  /** A line under the buttons: why a fill or copy did not happen. */
  readonly note?: string
}

export const SUGGEST_CSS = `
.suggest { padding: 10px 12px; display: grid; gap: 8px; }
.pw { font-size: 14px; word-break: break-all; user-select: all; padding: 8px; border-radius: 6px;
  background: #f4f4f5; letter-spacing: .02em; }
.btns { display: flex; gap: 6px; flex-wrap: wrap; }
.btn { border: 1px solid rgba(0,0,0,.14); border-radius: 6px; background: none; color: inherit;
  padding: 5px 9px; font: inherit; cursor: pointer; }
.btn:hover { background: #ecfdf5; }
.btn.primary { background: #059669; border-color: #059669; color: #fff; }
.btn.primary:hover { background: #047857; }
.link { display: block; width: 100%; border: 0; border-top: 1px solid rgba(0,0,0,.08);
  background: none; color: inherit; font: inherit; text-align: left; padding: 9px 12px;
  cursor: pointer; }
.link:hover { background: #ecfdf5; }
.opts { display: grid; gap: 6px; padding: 0 12px 10px; }
.optrow { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.opt[aria-pressed="true"] { background: #d1fae5; border-color: #059669; color: #065f46; }
.note { color: #555; font-size: 12px; }
.note:empty { display: none; }
.field { display: grid; gap: 4px; }
.fieldlabel { font-size: 11px; text-transform: uppercase; letter-spacing: .04em; color: #555; }
.fieldline { display: flex; gap: 6px; }
.fieldinput { flex: 1; min-width: 0; box-sizing: border-box; border: 1px solid rgba(0,0,0,.18);
  border-radius: 6px; padding: 5px 8px; font: inherit; color: inherit; background: transparent; }
.fieldinput:focus-visible { outline: 2px solid #059669; outline-offset: -1px; }
.offerframe { position: fixed; top: 12px; right: 12px; width: 320px; height: 0; border: 0;
  border-radius: 10px; box-shadow: 0 12px 32px rgba(0,0,0,.18); pointer-events: auto;
  background: transparent; color-scheme: normal; }
/* The card itself, drawn inside its own frame (src/offer); the frame above places it. */
.offer { box-sizing: border-box; border-radius: 10px; border: 1px solid rgba(0,0,0,.12);
  background: #fff; color: #111; padding: 12px;
  display: grid; gap: 10px; animation: rise 160ms cubic-bezier(.22,1,.36,1); }
.btn:focus-visible, .link:focus-visible, .close:focus-visible, .row:focus-visible,
.action:focus-visible { outline: 2px solid #059669; outline-offset: -2px; }
@media (prefers-color-scheme: dark) {
  .pw { background: #262626; }
  .btn { border-color: rgba(255,255,255,.18); }
  .btn:hover, .link:hover { background: rgba(52,211,153,.12); }
  .link { border-color: rgba(255,255,255,.1); }
  .opt[aria-pressed="true"] { background: rgba(52,211,153,.18); color: #6ee7b7; }
  .note, .fieldlabel { color: #aaa; }
  .fieldinput { border-color: rgba(255,255,255,.2); }
  .offer { background: #161616; color: #eee; border-color: rgba(255,255,255,.12); }
}
`

type Make = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls: string,
  text?: string
) => HTMLElementTagNameMap[K]
type Press = (el: HTMLElement, act: (e: MouseEvent) => void) => void

interface SuggestDom {
  readonly make: Make
  readonly onPress: Press
  readonly act: (action: SuggestAction, e: MouseEvent) => void
}

function button(dom: SuggestDom, cls: string, [text, action]: [string, SuggestAction]) {
  const b = dom.make('button', cls, text)
  b.type = 'button'
  b.dataset.action = action
  dom.onPress(b, (e) => dom.act(action, e))
  return b
}

function options(dom: SuggestDom, prefs: SuggestPrefs): HTMLElement {
  const opts = dom.make('div', 'opts')
  const length = dom.make('div', 'optrow')
  const shorter = button(dom, 'btn', ['-', 'shorter'])
  shorter.setAttribute('aria-label', SUGGEST_COPY.shorter)
  const longer = button(dom, 'btn', ['+', 'longer'])
  longer.setAttribute('aria-label', SUGGEST_COPY.longer)
  const value = dom.make('span', '', `${SUGGEST_COPY.length}: ${prefs.length}`)
  value.setAttribute('aria-live', 'polite')
  const steps = dom.make('span', 'btns')
  steps.append(shorter, longer)
  length.append(value, steps)
  const toggles = dom.make('div', 'btns')
  for (const key of ['symbols', 'digits', 'upper'] as const) {
    const t = button(dom, 'btn opt', [SUGGEST_COPY[key], key])
    t.setAttribute('aria-pressed', String(prefs[key]))
    toggles.append(t)
  }
  opts.append(length, toggles)
  return opts
}

/** The menu body on a new-password field: the suggestion first, then the two links. */
export function suggestBody(dom: SuggestDom, c: SuggestContent): HTMLElement[] {
  const top = dom.make('div', 'suggest')
  const pw = dom.make('div', 'pw', c.password)
  pw.setAttribute('aria-label', SUGGEST_COPY.heading)
  const btns = dom.make('div', 'btns')
  const regen = button(dom, 'btn', ['↻', 'regenerate'])
  regen.setAttribute('aria-label', SUGGEST_COPY.regenerate)
  regen.title = SUGGEST_COPY.regenerate
  btns.append(
    button(dom, 'btn primary', [SUGGEST_COPY.fill, 'fill']),
    button(dom, 'btn', [c.copied ? SUGGEST_COPY.copied : SUGGEST_COPY.copy, 'copy']),
    regen
  )
  top.append(pw, btns)
  if (c.note) {
    const note = dom.make('div', 'note', c.note)
    note.setAttribute('role', 'status')
    top.append(note)
  }
  const customize = button(dom, 'link', [SUGGEST_COPY.customize, 'customize'])
  customize.setAttribute('aria-expanded', String(c.customizing))
  const out: HTMLElement[] = [top, customize]
  if (c.customizing) {
    out.push(options(dom, c.prefs))
  }
  out.push(button(dom, 'link', [SUGGEST_COPY.viewSaved, 'viewSaved']))
  return out
}

/** The save offer card's content: a question with Save and Not now, or a plain line. */
/** The login the offer shows for editing before it is saved. */
export interface OfferLogin {
  readonly username: string
  readonly password: string
  readonly update?: boolean
}

export interface OfferChoices {
  readonly login?: OfferLogin
  onSave(e: MouseEvent, login: { username: string; password: string }): void
  onDismiss(): void
}

function offerField(
  dom: Pick<SuggestDom, 'make' | 'onPress'>,
  label: string,
  field: { readonly value: string; readonly secret: boolean }
): { row: HTMLElement; input: HTMLInputElement } {
  const { value, secret } = field
  const row = dom.make('label', 'field')
  row.append(dom.make('span', 'fieldlabel', label))
  const line = dom.make('div', 'fieldline')
  const input = dom.make('input', 'fieldinput') as HTMLInputElement
  input.type = secret ? 'password' : 'text'
  input.value = value
  input.autocomplete = 'off'
  input.spellcheck = false
  input.setAttribute('aria-label', label)
  line.append(input)
  if (secret) {
    const toggle = dom.make('button', 'btn', SAVE_COPY.show)
    toggle.type = 'button'
    toggle.setAttribute('aria-label', `${SAVE_COPY.show} ${label.toLowerCase()}`)
    dom.onPress(toggle, () => {
      const shown = input.type === 'text'
      input.type = shown ? 'password' : 'text'
      toggle.textContent = shown ? SAVE_COPY.show : SAVE_COPY.hide
      toggle.setAttribute(
        'aria-label',
        `${shown ? SAVE_COPY.show : SAVE_COPY.hide} ${label.toLowerCase()}`
      )
    })
    line.append(toggle)
  }
  row.append(line)
  return { row, input }
}

export function offerBody(
  dom: Pick<SuggestDom, 'make' | 'onPress'>,
  text: string,
  choices: OfferChoices | null
): HTMLElement[] {
  const line = dom.make('div', '', text)
  line.setAttribute('role', 'status')
  if (!choices) {
    return [line]
  }
  const fields = choices.login
    ? {
        username: offerField(dom, SAVE_COPY.username, {
          value: choices.login.username,
          secret: false
        }),
        password: offerField(dom, SAVE_COPY.password, {
          value: choices.login.password,
          secret: true
        })
      }
    : null
  const note = dom.make('div', 'note')
  const btns = dom.make('div', 'btns')
  const save = dom.make(
    'button',
    'btn primary',
    choices.login?.update ? SAVE_COPY.update : SAVE_COPY.save
  )
  save.type = 'button'
  dom.onPress(save, (e) => {
    const login = {
      username: fields?.username.input.value ?? choices.login?.username ?? '',
      password: fields?.password.input.value ?? choices.login?.password ?? ''
    }
    if (fields && !login.password) {
      note.textContent = SAVE_COPY.emptyPassword
      fields.password.input.focus()
      return
    }
    choices.onSave(e, login)
  })
  const later = dom.make('button', 'btn', SAVE_COPY.notNow)
  later.type = 'button'
  dom.onPress(later, () => choices.onDismiss())
  btns.append(save, later)
  return fields ? [line, fields.username.row, fields.password.row, note, btns] : [line, btns]
}
