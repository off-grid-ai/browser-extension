// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_RPC_PLAINTEXT_BYTES, SEALED_METADATA_BYTES } from '../bridge/limits'
import { formatAriaSnapshot, mayNavigate, refId, roleOf, runPageTool } from './aria'

const all = () => true

function page(html: string) {
  document.body.innerHTML = html
  document.title = 'Synthetic shop'
}

const snap = () => runPageTool(document, { tool: 'browser_snapshot', args: {} }, all)

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('formatAriaSnapshot notices', () => {
  it('tells the desktop when controls were left out', () => {
    const text = formatAriaSnapshot({
      url: 'u',
      title: 't',
      text: '',
      elements: [],
      truncated: true
    })
    expect(text).toContain('snapshot was cut')
  })
})

describe('browser_snapshot', () => {
  it('bounds the encoded reply when formatting adds many text lines', () => {
    page(`<main>${'x\n'.repeat(Math.floor(MAX_RPC_PLAINTEXT_BYTES / 4))}</main>`)
    const result = snap()
    expect(result.text).toContain('snapshot was cut')
    expect(new TextEncoder().encode(JSON.stringify(result)).length).toBeLessThanOrEqual(
      Math.floor((MAX_RPC_PLAINTEXT_BYTES - SEALED_METADATA_BYTES) / 2)
    )
  })

  it("prints Playwright MCP's page state, with refs the desktop loop acts on", () => {
    page(`
      <main><p>Welcome to the shop.</p></main>
      <a href="https://shop.test/cart">Cart</a>
      <label for="q">Search products</label><input id="q" value="boots">
      <input type="password" value="hunter2" aria-label="Password">
      <input type="checkbox" checked aria-label="Remember me">
      <select aria-label="Size"><option>M</option></select>
      <button disabled>Pay</button>`)
    const r = snap()
    expect(r.isError).toBe(false)
    const lines = r.text.split('\n')
    expect(lines.slice(0, 5)).toEqual([
      '### Page state',
      `- Page URL: ${document.location.href}`,
      '- Page Title: Synthetic shop',
      '- Page Snapshot:',
      '```yaml'
    ])
    expect(r.text).toContain('- link "Cart" [ref=e1]: https://shop.test/cart')
    expect(r.text).toContain('- textbox "Search products" [ref=e2]: "boots"')
    expect(r.text).toContain('- textbox "Password" [filled] [ref=e3]')
    expect(r.text).toContain('- checkbox "Remember me" [checked] [ref=e4]')
    expect(r.text).toContain('- combobox "Size" [ref=e5]')
    expect(r.text).toContain('- button "Pay" [disabled] [ref=e6]')
    expect(r.text).toContain('- text: "Welcome to the shop."')
    // A password value is never read.
    expect(r.text).not.toContain('hunter2')
    expect(lines.at(-1)).toBe('```')
  })

  it('gives headings refs, as Playwright does, so a task can cite one as evidence', () => {
    // Found against the real desktop: asked for a page's main heading, its model kept acting on
    // a heading ref this snapshot never had, until the step limit.
    page('<h1>Synthetic Outfitters</h1><button>Buy</button><h2>Boots</h2>')
    const r = snap()
    expect(r.text).toContain('- button "Buy" [ref=e1]')
    expect(r.text).toContain('- heading "Synthetic Outfitters" [level=1] [ref=e2]')
    expect(r.text).toContain('- heading "Boots" [level=2] [ref=e3]')
    // The ref resolves: acting on it is not a stale-ref error.
    expect(runPageTool(document, { tool: 'browser_click', args: { target: 'e2' } }).isError).toBe(
      false
    )
  })

  it('maps tags and input types to roles', () => {
    expect(roleOf({ tag: 'textarea' })).toBe('textbox')
    expect(roleOf({ tag: 'input' })).toBe('textbox')
    expect(roleOf({ tag: 'input', type: 'radio' })).toBe('radio')
    expect(roleOf({ tag: 'input', type: 'submit' })).toBe('button')
    expect(roleOf({ tag: 'div' })).toBe('button')
    expect(
      formatAriaSnapshot({
        url: 'u',
        title: 't',
        text: '',
        elements: [{ id: 1, tag: 'a', label: '' }]
      })
    ).toContain('- link [ref=e1]')
  })
})

describe('acting on refs', () => {
  it('types, submits, clicks and selects by ref', () => {
    page(`
      <form><input aria-label="Search"><button type="submit">Go</button></form>
      <select aria-label="Size"><option value="s">Small</option><option value="m">Medium</option></select>`)
    const submitted = vi.fn((e: Event) => e.preventDefault())
    document.querySelector('form')!.addEventListener('submit', submitted)
    snap()

    expect(
      runPageTool(document, {
        tool: 'browser_type',
        args: { target: 'e1', text: 'boots', submit: true }
      })
    ).toEqual({
      text: 'Typed into "Search" and submitted.',
      isError: false
    })
    expect(document.querySelector('input')!.value).toBe('boots')
    expect(submitted).toHaveBeenCalledTimes(1)

    const clicked = vi.fn()
    document.querySelector('button')!.addEventListener('click', clicked)
    expect(runPageTool(document, { tool: 'browser_click', args: { ref: 'e2' } }).isError).toBe(
      false
    )
    expect(clicked).toHaveBeenCalled()

    expect(
      runPageTool(document, {
        tool: 'browser_select_option',
        args: { target: 'e3', values: ['Medium'] }
      })
    ).toMatchObject({
      isError: false
    })
    expect(document.querySelector('select')!.value).toBe('m')
  })

  it('presses Enter on the focused field and submits its form; hovers by ref', () => {
    page(`<form><input aria-label="Search"></form>`)
    const submitted = vi.fn((e: Event) => e.preventDefault())
    document.querySelector('form')!.addEventListener('submit', submitted)
    snap()
    document.querySelector('input')!.focus()
    expect(runPageTool(document, { tool: 'browser_press_key', args: { key: 'Enter' } }).text).toBe(
      'Pressed Enter and submitted the form.'
    )
    expect(submitted).toHaveBeenCalledTimes(1)
    expect(runPageTool(document, { tool: 'browser_press_key', args: { key: 'Tab' } }).isError).toBe(
      false
    )
    const over = vi.fn()
    document.querySelector('input')!.addEventListener('mouseover', over)
    expect(runPageTool(document, { tool: 'browser_hover', args: { target: 'e1' } }).isError).toBe(
      false
    )
    expect(over).toHaveBeenCalled()
  })

  it('words a missing ref so the desktop re-snapshots instead of ending the task', () => {
    // The desktop's isStaleReference (browser-playwright-task-support.ts): only text naming a
    // ref or element AND stale / not found / not exist / snapshot / resolve gets a fresh
    // snapshot; any other error ends the web task.
    const isStale = (text: string) =>
      /ref|element/.test(text.toLowerCase()) &&
      /stale|not found|not exist|snapshot|resolve/.test(text.toLowerCase())
    page(
      '<button>B</button><input aria-label="Q"><select aria-label="S"><option>a</option></select>'
    )
    snap()
    for (const [tool, args] of [
      ['browser_click', { target: 'e99' }],
      ['browser_type', { target: 'e99', text: 'x' }],
      ['browser_select_option', { target: 'e99', values: ['a'] }],
      ['browser_hover', { target: 'e99' }]
    ] as const) {
      const result = runPageTool(document, { tool, args })
      expect(result.isError).toBe(true)
      expect(isStale(result.text)).toBe(true)
    }
  })

  it('prints field state as Playwright-style flags the desktop model can read', () => {
    page(`
      <input aria-label="Email" type="email" required aria-invalid="true" value="a@b">
      <input aria-label="Password" type="password" required>
      <button disabled>Create Account</button>`)
    const r = snap()
    expect(r.text).toContain('- textbox "Email" [required] [invalid] [ref=e1]: "a@b"')
    expect(r.text).toContain('- textbox "Password" [required] [ref=e2]')
    expect(r.text).toContain('- button "Create Account" [disabled] [ref=e3]')
    expect(runPageTool(document, { tool: 'browser_click', args: { target: 'e3' } })).toEqual({
      isError: true,
      text: '"Create Account" is disabled, so clicking it does nothing. Fill the fields marked required or invalid first.'
    })
  })

  it('refuses, with a reason the model can act on', () => {
    page(`<input type="password" aria-label="Password"><select aria-label="Size"></select>`)
    snap()
    expect(
      runPageTool(document, { tool: 'browser_type', args: { target: 'e1', text: 'x' } })
    ).toMatchObject({
      isError: true,
      text: expect.stringContaining('does not type passwords')
    })
    expect(runPageTool(document, { tool: 'browser_click', args: { target: 'nope' } }).isError).toBe(
      true
    )
    expect(runPageTool(document, { tool: 'browser_click', args: { target: 'e99' } }).isError).toBe(
      true
    )
    expect(runPageTool(document, { tool: 'browser_hover', args: { target: 'e99' } }).isError).toBe(
      true
    )
    expect(
      runPageTool(document, { tool: 'browser_select_option', args: { target: 'e2', values: [] } })
        .isError
    ).toBe(true)
    expect(runPageTool(document, { tool: 'browser_press_key', args: {} }).isError).toBe(true)
    expect(runPageTool(document, { tool: 'browser_drag', args: {} }).text).toMatch(/not available/)
  })

  it('reads refs strictly', () => {
    expect(refId('e12')).toBe(12)
    expect(refId(' e3 ')).toBe(3)
    expect(refId('12')).toBeNull()
    expect(refId('e1; drop')).toBeNull()
    expect(refId(5)).toBeNull()
  })
})

describe('mayNavigate', () => {
  it('flags the actions that can open another page, so the next call waits for it', () => {
    for (const tool of [
      'browser_click',
      'browser_type',
      'browser_select_option',
      'browser_press_key'
    ]) {
      expect(mayNavigate(tool)).toBe(true)
    }
    for (const tool of ['browser_snapshot', 'browser_hover', 'browser_navigate']) {
      expect(mayNavigate(tool)).toBe(false)
    }
  })
})
