// The suggested-password section of the in-field menu, and the save offer card. DOM only:
// what to show comes from ./inline-suggest.ts, the words from shared/inline/view-model.ts.
// Every control is a button, so a press works through the press guard and from the keyboard.

import type { SuggestPrefs } from '@shared/inline/suggest'
import { isWholeNumber } from '@shared/vault/card'
import type { SubmittedCard } from '@shared/vault/types'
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
.suggest { padding: var(--og-space-sm) var(--og-space-md); display: grid; gap: var(--og-space-sm); }
.pw { font-size: var(--og-type-body-size); word-break: break-all; user-select: all; padding: var(--og-space-sm); border-radius: 6px;
  background: var(--og-surface); letter-spacing: .02em; }
.btns { display: flex; gap: var(--og-space-xs); flex-wrap: wrap; }
.btn { border: 1px solid rgb(var(--og-rgb-text) / .16); border-radius: 6px; background: none; color: inherit;
  padding: var(--og-space-xs) var(--og-space-sm); font: inherit; cursor: pointer; }
.btn:hover { background: rgb(var(--og-rgb-primary) / .1); }
.btn.primary { background: var(--og-primary); border-color: var(--og-primary); color: var(--og-background); }
.btn.primary:hover { background: var(--og-primary-dark); }
.link { display: block; width: 100%; border: 0; border-top: 1px solid var(--og-border);
  background: none; color: inherit; font: inherit; text-align: left; padding: var(--og-space-sm) var(--og-space-md);
  cursor: pointer; }
.link:hover { background: rgb(var(--og-rgb-primary) / .1); }
.opts { display: grid; gap: var(--og-space-xs); padding: 0 var(--og-space-md) var(--og-space-sm); }
.optrow { display: flex; align-items: center; justify-content: space-between; gap: var(--og-space-sm); }
.opt[aria-pressed="true"] { background: rgb(var(--og-rgb-primary) / .16); border-color: var(--og-primary); color: var(--og-primary-dark); }
.note { color: var(--og-text-secondary); font-size: var(--og-type-h3-size); }
.note:empty { display: none; }
.field { display: grid; gap: var(--og-space-xs); }
.fieldlabel { font-size: var(--og-type-label-size); text-transform: uppercase; letter-spacing: .04em; color: var(--og-text-secondary); }
.fieldline { display: flex; gap: var(--og-space-xs); }
.fieldinput { flex: 1; min-width: 0; box-sizing: border-box; border: 1px solid rgb(var(--og-rgb-text) / .18);
  border-radius: 6px; padding: var(--og-space-xs) var(--og-space-sm); font: inherit; color: inherit; background: transparent; }
.fieldinput:focus-visible { outline: 2px solid var(--og-primary); outline-offset: -1px; }
.offerframe { position: fixed; top: var(--og-space-md); right: var(--og-space-md); width: 320px; height: 0; border: 0;
  border-radius: 10px; box-shadow: var(--og-shadow-sm); pointer-events: auto;
  background: transparent; color-scheme: normal; }
/* The card itself, drawn inside its own frame (src/offer); the frame above places it. */
.offer { box-sizing: border-box; border-radius: 10px; border: 1px solid var(--og-border-light);
  background: var(--og-background); color: var(--og-text); padding: var(--og-space-md);
  display: grid; gap: var(--og-space-sm); animation: rise 160ms cubic-bezier(.22,1,.36,1); }
.btn:focus-visible, .link:focus-visible, .close:focus-visible, .row:focus-visible,
.action:focus-visible { outline: 2px solid var(--og-primary); outline-offset: -2px; }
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
  /** Desktop is away: the card offers to open it, beside Save. */
  onOpenDesktop?(e: MouseEvent): void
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

type OfferDom = Pick<SuggestDom, 'make' | 'onPress'>

/** The offer's buttons: Save or Update, Not now, and Open Desktop when it is away. */
function offerButtons(
  dom: OfferDom,
  o: {
    readonly update?: boolean | undefined
    onSave(e: MouseEvent): void
    onDismiss(): void
    onOpenDesktop?: ((e: MouseEvent) => void) | undefined
  }
): HTMLElement {
  const btns = dom.make('div', 'btns')
  const add = (cls: string, text: string, act: (e: MouseEvent) => void) => {
    const b = dom.make('button', cls, text)
    b.type = 'button'
    dom.onPress(b, act)
    btns.append(b)
  }
  add('btn primary', o.update ? SAVE_COPY.update : SAVE_COPY.save, (e) => o.onSave(e))
  add('btn', SAVE_COPY.notNow, () => o.onDismiss())
  if (o.onOpenDesktop) {
    add('btn', SAVE_COPY.openDesktop, (e) => o.onOpenDesktop?.(e))
  }
  return btns
}

/** The offer to save a card: what was typed, to check and correct, then Save. */
export function cardOfferBody(
  dom: OfferDom,
  text: string,
  o: {
    readonly card: SubmittedCard
    readonly update?: boolean | undefined
    /** Why the last Save did not work, shown under the fields. */
    readonly note?: string | undefined
    onSave(e: MouseEvent, card: SubmittedCard): void
    onDismiss(): void
    onOpenDesktop?: ((e: MouseEvent) => void) | undefined
  }
): HTMLElement[] {
  const line = dom.make('div', '', text)
  line.setAttribute('role', 'status')
  const number = offerField(dom, SAVE_COPY.number, { value: o.card.number, secret: true })
  const expiry = offerField(dom, SAVE_COPY.expiry, { value: o.card.expiry, secret: false })
  expiry.input.placeholder = 'MM/YY'
  const name = offerField(dom, SAVE_COPY.cardholder, { value: o.card.cardholder, secret: false })
  const cvv = offerField(dom, SAVE_COPY.cvv, { value: o.card.cvv, secret: true })
  const note = dom.make('div', 'note', o.note ?? '')
  note.setAttribute('role', 'alert')
  const buttons = offerButtons(dom, {
    ...o,
    onSave: (e) => {
      const card = {
        number: number.input.value,
        expiry: expiry.input.value,
        cardholder: name.input.value,
        cvv: cvv.input.value
      }
      if (!isWholeNumber(card.number) || !card.expiry.trim()) {
        note.textContent = SAVE_COPY.cardIncomplete
        ;(card.expiry.trim() ? number : expiry).input.focus()
        return
      }
      o.onSave(e, card)
    }
  })
  return [line, number.row, expiry.row, name.row, cvv.row, note, buttons]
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
  const btns = offerButtons(dom, {
    update: choices.login?.update,
    onSave: (e) => {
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
    },
    onDismiss: () => choices.onDismiss(),
    onOpenDesktop: choices.onOpenDesktop
  })
  return fields ? [line, fields.username.row, fields.password.row, note, btns] : [line, btns]
}
