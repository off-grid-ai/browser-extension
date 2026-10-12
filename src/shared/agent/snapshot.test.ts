// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_RPC_PLAINTEXT_BYTES, SEALED_METADATA_BYTES } from '../bridge/limits'
import { formatAriaSnapshot } from './aria'
import { elementLabel, formatSnapshot, ID_ATTR, performAction, snapshotPage } from './snapshot'

const all = () => true

function page(html: string) {
  document.body.innerHTML = html
  document.title = 'Synthetic shop'
}

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('snapshotPage', () => {
  it('numbers interactive elements and describes them', () => {
    page(`
      <main><p>Welcome to the shop.</p></main>
      <a href="/cart">Cart</a>
      <label for="q">Search</label><input id="q" value="shoes">
      <input type="password" value="hunter2" aria-label="Password">
      <input type="checkbox" checked aria-label="Remember me">
      <select aria-label="Size"><option>S</option><option selected>M</option></select>
      <button disabled>Buy</button>
      <input type="hidden" value="csrf">
    `)
    const s = snapshotPage(document, all)
    expect(s.title).toBe('Synthetic shop')
    expect(s.text).toContain('Welcome to the shop.')
    expect(s.elements).toEqual([
      { id: 1, tag: 'a', label: 'Cart', href: 'http://localhost:3000/cart' },
      { id: 2, tag: 'input', label: 'Search', type: 'text', value: 'shoes' },
      { id: 3, tag: 'input', label: 'Password', type: 'password', filled: true },
      { id: 4, tag: 'input', label: 'Remember me', type: 'checkbox', checked: true },
      { id: 5, tag: 'select', label: 'Size', value: 'M' },
      { id: 6, tag: 'button', label: 'Buy', disabled: true }
    ])
  })

  it('never reads a password value', () => {
    page('<input type="password" value="hunter2">')
    expect(JSON.stringify(snapshotPage(document, all))).not.toContain('hunter2')
  })

  it('skips invisible elements and renumbers on every call', () => {
    page('<button>A</button><button class="hide">B</button><button>C</button>')
    const s = snapshotPage(document, (el) => !el.classList.contains('hide'))
    expect(s.elements.map((e) => [e.id, e.label])).toEqual([
      [1, 'A'],
      [2, 'C']
    ])
    expect(document.querySelector('.hide')?.hasAttribute(ID_ATTR)).toBe(false)
    snapshotPage(document, all)
    expect(document.querySelector('.hide')?.getAttribute(ID_ATTR)).toBe('2')
  })

  it('marks a control disabled by attribute, fieldset or aria-disabled', () => {
    page(`
      <fieldset disabled><button>In fieldset</button></fieldset>
      <div role="button" aria-disabled="true">Custom</div>
      <button aria-disabled="false">Live</button>`)
    expect(snapshotPage(document, all).elements.map((e) => [e.label, e.disabled])).toEqual([
      ['In fieldset', true],
      ['Custom', true],
      ['Live', undefined]
    ])
  })

  it('says which fields are required, rejected or (for a password) filled', () => {
    page(`
      <input aria-label="Email" type="email" required value="not-an-email">
      <input aria-label="Name" aria-required="true">
      <input aria-label="Company" aria-invalid="true" value="x">
      <input aria-label="Password" type="password" required>
      <input aria-label="Confirm" type="password" value="s3cret">
      <select aria-label="Country" required><option value="">-</option></select>
      <input type="checkbox" required aria-label="Terms">
      <button>Create Account</button>`)
    const s = snapshotPage(document, all)
    const state = s.elements.map(({ label, required, invalid, filled }) => ({
      label,
      required,
      invalid,
      filled
    }))
    expect(state).toEqual([
      { label: 'Email', required: true, invalid: true, filled: undefined },
      // Empty and required is shown by `required` with no value, not as invalid.
      { label: 'Name', required: true, invalid: undefined, filled: undefined },
      { label: 'Company', required: undefined, invalid: true, filled: undefined },
      { label: 'Password', required: true, invalid: undefined, filled: undefined },
      { label: 'Confirm', required: undefined, invalid: undefined, filled: true },
      { label: 'Country', required: true, invalid: undefined, filled: undefined },
      // Checkbox and button state is `checked` / `disabled`, not field state.
      { label: 'Terms', required: undefined, invalid: undefined, filled: undefined },
      { label: 'Create Account', required: undefined, invalid: undefined, filled: undefined }
    ])
    expect(JSON.stringify(s)).not.toContain('s3cret')
  })

  it('returns all 500 controls and page text above 4000 characters', () => {
    page(
      Array.from({ length: 500 }, (_, i) => `<button>B${i}</button>`).join('') +
        `<p>${'word '.repeat(2000)}</p>`
    )
    const snap = snapshotPage(document, all)
    expect(snap.elements).toHaveLength(500)
    expect(snap.elements.at(-1)).toMatchObject({ id: 500, label: 'B499' })
    expect(snap.text).toContain('word '.repeat(1999))
    expect(snap).not.toHaveProperty('truncated')
  })

  it('uses the default layout check, which jsdom reports as unrendered', () => {
    page('<button>A</button>')
    expect(snapshotPage(document).elements).toEqual([])
  })
})

describe('elementLabel', () => {
  it.each([
    ['<button aria-label="Close">x</button>', 'Close'],
    ['<span id="l">Email</span><input aria-labelledby="l">', 'Email'],
    ['<label>Name <input></label>', 'Name'],
    ['<input placeholder="Search here">', 'Search here'],
    ['<input type="submit" value="Go">', 'Go'],
    ['<img alt="Logo" role="button">', 'Logo'],
    ['<input name="zip">', 'zip'],
    ['<a href="#" title="Help"></a>', 'Help']
  ])('%s -> %s', (html, label) => {
    page(html)
    const el = document.querySelector('button,input,img,a') as Element
    expect(elementLabel(el)).toBe(label)
  })
})

describe('snapshot transport limit', () => {
  it('keeps the first controls that fit and reports truncation', () => {
    const label = '界"\\'.repeat(2000)
    page('<main>' + 'text '.repeat(200) + '</main>')
    for (let i = 0; i < 500; i++) {
      const button = document.createElement('button')
      button.setAttribute('aria-label', `${i}${label}`)
      document.body.append(button)
    }
    const snap = snapshotPage(document, all)
    expect(snap.truncated).toBe(true)
    expect(snap.elements.length).toBeGreaterThan(0)
    expect(snap.elements.length).toBeLessThan(500)
    expect(snap.elements.map((e) => e.id)).toEqual(
      Array.from({ length: snap.elements.length }, (_, i) => i + 1)
    )
    const budget = Math.floor((MAX_RPC_PLAINTEXT_BYTES - SEALED_METADATA_BYTES) / 2)
    expect(new TextEncoder().encode(JSON.stringify(snap)).length).toBeLessThanOrEqual(budget)
    const next = {
      id: snap.elements.length + 1,
      tag: 'button',
      label: `${snap.elements.length}${label}`
    }
    expect(
      new TextEncoder().encode(JSON.stringify({ ...snap, elements: [...snap.elements, next] }))
        .length
    ).toBeGreaterThan(budget)
    expect(
      new TextEncoder().encode(JSON.stringify({ text: formatAriaSnapshot(snap), isError: false }))
        .length
    ).toBeLessThan(MAX_RPC_PLAINTEXT_BYTES - SEALED_METADATA_BYTES)
    expect(formatSnapshot(snap)).toContain('snapshot was cut')
  })

  it('bounds page text and metadata even without controls', () => {
    page(`<main>${'界"\\'.repeat(MAX_RPC_PLAINTEXT_BYTES)}</main>`)
    document.title = 't'.repeat(MAX_RPC_PLAINTEXT_BYTES)
    const snap = snapshotPage(document, all)
    expect(snap.truncated).toBe(true)
    expect(new TextEncoder().encode(JSON.stringify(snap)).length).toBeLessThanOrEqual(
      Math.floor((MAX_RPC_PLAINTEXT_BYTES - SEALED_METADATA_BYTES) / 2)
    )
  })
})

describe('formatSnapshot', () => {
  it('renders one line per element plus the page text', () => {
    const text = formatSnapshot({
      url: 'https://shop.example/',
      title: 'Shop',
      text: 'Hello',
      elements: [
        { id: 1, tag: 'input', type: 'checkbox', label: 'Agree', checked: false },
        { id: 2, tag: 'a', label: 'Cart', href: 'https://shop.example/cart' },
        { id: 3, tag: 'button', label: 'Buy', disabled: true },
        {
          id: 4,
          tag: 'input',
          type: 'text',
          label: 'Q',
          value: 'x',
          required: true,
          invalid: true
        },
        { id: 5, tag: 'input', type: 'password', label: 'P', filled: true }
      ]
    })
    expect(text).toContain('[1] input:checkbox "Agree" unchecked')
    expect(text).toContain('[2] a "Cart" -> https://shop.example/cart')
    expect(text).toContain('[3] button "Buy" disabled')
    expect(text).toContain('[4] input:text "Q" value="x" required invalid')
    expect(text).toContain('[5] input:password "P" filled')
    expect(text).toContain('Page text:\nHello')
  })

  it('says when there are no elements', () => {
    expect(formatSnapshot({ url: '', title: '', text: '', elements: [] })).toContain('(none)')
  })
})

describe('performAction', () => {
  it('clicks by id', () => {
    page('<button>Go</button>')
    snapshotPage(document, all)
    const onClick = vi.fn()
    document.querySelector('button')?.addEventListener('click', onClick)
    expect(performAction(document, { tool: 'click', id: 1 })).toEqual({
      ok: true,
      message: 'Clicked "Go".',
      label: 'Go'
    })
    expect(onClick).toHaveBeenCalledOnce()
  })

  it('refuses to click a disabled control instead of reporting a click that did nothing', () => {
    page(
      `<button disabled>Create Account</button><div role="button" aria-disabled="true">Next</div>`
    )
    snapshotPage(document, all)
    const onClick = vi.fn()
    document.querySelector('div')?.addEventListener('click', onClick)
    for (const id of [1, 2]) {
      expect(performAction(document, { tool: 'click', id })).toMatchObject({
        ok: false,
        message: expect.stringContaining('is disabled, so clicking it does nothing')
      })
    }
    expect(onClick).not.toHaveBeenCalled()
  })

  it('types with input events and can submit the form', () => {
    page('<form><input aria-label="Search"></form>')
    snapshotPage(document, all)
    const input = document.querySelector('input') as HTMLInputElement
    const onInput = vi.fn()
    const onSubmit = vi.fn((e: Event) => e.preventDefault())
    input.addEventListener('input', onInput)
    document.querySelector('form')?.addEventListener('submit', onSubmit)
    const result = performAction(document, { tool: 'type', id: 1, text: 'boots', submit: true })
    expect(result).toEqual({
      ok: true,
      message: 'Typed into "Search" and submitted.',
      label: 'Search'
    })
    expect(input.value).toBe('boots')
    expect(onInput).toHaveBeenCalled()
    expect(onSubmit).toHaveBeenCalledOnce()
  })

  it('types into a textarea without submitting', () => {
    page('<textarea aria-label="Note"></textarea>')
    snapshotPage(document, all)
    expect(
      performAction(document, { tool: 'type', id: 1, text: 'hi', submit: false }).message
    ).toBe('Typed into "Note".')
  })

  it('refuses to type a password', () => {
    page('<input type="password" aria-label="Password">')
    snapshotPage(document, all)
    const result = performAction(document, { tool: 'type', id: 1, text: 'x', submit: false })
    expect(result.ok).toBe(false)
    expect((document.querySelector('input') as HTMLInputElement).value).toBe('')
  })

  it.each([
    ['a one-time code by autocomplete', '<input autocomplete="one-time-code" aria-label="Code">'],
    ['a card number by autocomplete', '<input autocomplete="cc-number" aria-label="Number">'],
    ['a CVV by label', '<input aria-label="CVV">'],
    ['a verification code by placeholder', '<input placeholder="Verification code">'],
    ['an OTP by name', '<input name="otp" aria-label="Enter it">'],
    ['a card number by label', '<input aria-label="Card number">'],
    ['a CAPTCHA by id', '<input id="captcha-answer" aria-label="Answer">']
  ])('refuses to type into %s, leaving it to the user', (_label, html) => {
    // The prompt alone asked for this; a small model ignores prompts. Code enforces it, as the
    // desktop does (browser-playwright-actions.ts isPrivateSemanticTarget).
    page(html)
    snapshotPage(document, all)
    const result = performAction(document, { tool: 'type', id: 1, text: '123456', submit: false })
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining('Ask the user') })
    expect((document.querySelector('input') as HTMLInputElement).value).toBe('')
  })

  it('still types into an ordinary field that mentions none of these', () => {
    page('<input aria-label="Search products" name="q">')
    snapshotPage(document, all)
    expect(performAction(document, { tool: 'type', id: 1, text: 'x', submit: false }).ok).toBe(true)
  })

  it('types into a rich-text editor (contenteditable), firing input', () => {
    page('<div contenteditable="true" aria-label="Message body"></div>')
    snapshotPage(document, all)
    const editor = document.querySelector('div') as HTMLDivElement
    const typed: string[] = []
    editor.addEventListener('input', (e) => typed.push((e as InputEvent).data ?? ''))
    const result = performAction(document, { tool: 'type', id: 1, text: 'Hello', submit: false })
    expect(result).toMatchObject({ ok: true, message: 'Typed into "Message body".' })
    expect(editor.textContent).toBe('Hello')
    expect(typed).toEqual(['Hello'])
  })

  it('refuses to type into a non-field', () => {
    page('<button>B</button>')
    snapshotPage(document, all)
    expect(performAction(document, { tool: 'type', id: 1, text: 'x', submit: false }).ok).toBe(
      false
    )
  })

  it('selects by text or value', () => {
    page(
      '<select aria-label="Size"><option value="s">Small</option><option value="l">Large</option></select>'
    )
    snapshotPage(document, all)
    const select = document.querySelector('select') as HTMLSelectElement
    expect(performAction(document, { tool: 'select', id: 1, value: 'large' }).ok).toBe(true)
    expect(select.value).toBe('l')
    expect(performAction(document, { tool: 'select', id: 1, value: 's' }).ok).toBe(true)
    expect(select.value).toBe('s')
    expect(performAction(document, { tool: 'select', id: 1, value: 'XL' }).ok).toBe(false)
  })

  it('refuses select on a non-dropdown', () => {
    page('<button>B</button>')
    snapshotPage(document, all)
    expect(performAction(document, { tool: 'select', id: 1, value: 'x' }).ok).toBe(false)
  })

  it('omits the label for an unnamed element', () => {
    page('<button></button>')
    snapshotPage(document, all)
    expect('label' in performAction(document, { tool: 'click', id: 1 })).toBe(false)
  })

  it('reports a stale id', () => {
    page('<button>B</button>')
    expect(performAction(document, { tool: 'click', id: 9 }).message).toMatch(/read_page/)
  })
})
