// @vitest-environment jsdom
// Where Scribe helps on pages that copy real markup (e2e/fixtures/pages): a Shopify checkout,
// Gmail's compose, Notion, Drive and Trello rename boxes, a Sheets and Airtable grid, a docs
// site's search and filter boxes, a login form and a chat composer. The real field adapter and
// the shared rule run on each page as the e2e serves it; the e2e (scribe-prose-fields.spec.ts)
// proves the same on the built extension.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { scribeField } from '../src/shared/writing/fields'

const PAGES = resolve(__dirname, '../e2e/fixtures/pages')

// jsdom has no isContentEditable; browsers do. This stands in for the browser's own rule.
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'isContentEditable', {
    configurable: true,
    get(this: HTMLElement) {
      const owner = this.closest('[contenteditable]')
      return owner !== null && owner.getAttribute('contenteditable') !== 'false'
    }
  })
})

function open(page: string): void {
  const html = readFileSync(resolve(PAGES, page), 'utf8')
  document.documentElement.innerHTML = new DOMParser().parseFromString(
    html,
    'text/html'
  ).documentElement.innerHTML
}

const field = (selector: string) => document.querySelector(selector)
const helps = (selector: string, ask = {}) => scribeField(field(selector), ask) !== null

/** Every field the selector matches, with whether Scribe helps there unasked. */
const each = (selector: string) =>
  Array.from(document.querySelectorAll(selector), (el) => ({
    field: el.getAttribute('name') ?? el.id,
    helps: scribeField(el) !== null
  }))

describe('a checkout', () => {
  it('stays out of names, addresses, the phone, the email and the card', () => {
    open('checkout.html')
    const data = each('input')
    expect(data.length).toBeGreaterThan(10)
    expect(data.filter((f) => f.helps)).toEqual([])
  })

  it('helps in the order note', () => {
    open('checkout.html')
    expect(helps('#note')).toBe(true)
  })
})

describe('a login form', () => {
  it('stays out of the username and the password, even when asked into the password', () => {
    open('login.html')
    expect(each('input').filter((f) => f.helps)).toEqual([])
    expect(helps('input[type=password]', { invoked: true })).toBe(false)
  })
})

describe('a site search', () => {
  it('stays out of the search, filter, jump and address boxes', () => {
    open('search.html')
    expect(each('input').filter((f) => f.helps)).toEqual([])
  })

  it('helps in the feedback box', () => {
    open('search.html')
    expect(helps('#feedback')).toBe(true)
  })
})

describe('rename boxes', () => {
  it('stays out of the Notion title, the Drive rename box and the Trello card title', () => {
    open('rename.html')
    expect(helps('[data-content-editable-leaf]')).toBe(false)
    expect(helps('#drive-rename')).toBe(false)
    expect(helps('[data-testid=card-back-title-input]')).toBe(false)
  })

  it('helps in the comment box beside them', () => {
    open('rename.html')
    expect(helps('#comment')).toBe(true)
  })

  it('rewrites in a rename box when the person asks', () => {
    open('rename.html')
    expect(helps('#drive-rename', { invoked: true })).toBe(true)
    expect(helps('[data-content-editable-leaf]', { invoked: true })).toBe(true)
  })
})

describe('a grid', () => {
  it('stays out of the cell editor, the formula bar and a long-text cell', () => {
    open('sheets.html')
    expect(helps('#cell-editor')).toBe(false)
    expect(helps('#t-formula-bar-input')).toBe(false)
    expect(helps('#airtable-long-text')).toBe(false)
  })
})

describe('Gmail compose', () => {
  it('helps in the body and the subject line, not the recipients', () => {
    open('gmail.html')
    expect(helps('[aria-label="Message Body"]')).toBe(true)
    expect(helps('[name=subjectbox]')).toBe(true)
    expect(helps('[aria-label="To recipients"]')).toBe(false)
  })
})

/** Lay the field out one line tall, as a browser draws an empty composer; jsdom draws nothing. */
function oneRow(selector: string): void {
  const el = field(selector) as HTMLElement
  el.getBoundingClientRect = () => ({ width: 600, height: 22 }) as DOMRect
}

describe('a chat composer', () => {
  it('helps in every composer though each is one line tall: @-mentions, a prompt, a reply', () => {
    open('chat.html')
    const composers = ['[aria-label="Message #general"]', '#prompt-textarea', 'textarea']
    composers.forEach(oneRow)
    expect(composers.filter((c) => !helps(c))).toEqual([])
  })
})
