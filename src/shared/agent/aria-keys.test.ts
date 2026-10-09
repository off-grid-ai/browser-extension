// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { runPageTool } from './aria'

// Audit row 10: browser_press_key must do what the key does in a browser, or say plainly that
// it only reached the page. A synthetic KeyboardEvent alone never moves focus, edits text or
// submits, so "success" without the action would leave a web task stuck believing it acted.

const press = (key: string) => runPageTool(document, { tool: 'browser_press_key', args: { key } })
const $ = <T extends Element>(sel: string) => document.querySelector(sel) as T
const NOT_PERFORMED = /does not run here/

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('Tab and Shift+Tab', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <input aria-label="First">
      <button disabled>Off</button>
      <input type="hidden" name="h">
      <a href="#x">Middle link</a>
      <input aria-label="Last">`
  })

  it('moves focus forward and back in document order, skipping what cannot take focus', () => {
    $<HTMLInputElement>('[aria-label=First]').focus()
    expect(press('Tab')).toEqual({ text: 'Focus moved to a "Middle link".', isError: false })
    expect(document.activeElement).toBe($('a'))
    press('Tab')
    expect(document.activeElement).toBe($('[aria-label=Last]'))
    press('Shift+Tab')
    expect(document.activeElement).toBe($('a'))
  })

  it('wraps at both ends, and starts from the edge when nothing has focus', () => {
    $<HTMLInputElement>('[aria-label=Last]').focus()
    press('Tab')
    expect(document.activeElement).toBe($('[aria-label=First]'))
    press('Shift+Tab')
    expect(document.activeElement).toBe($('[aria-label=Last]'))

    $<HTMLInputElement>('[aria-label=Last]').blur()
    press('Tab')
    expect(document.activeElement).toBe($('[aria-label=First]'))
    $<HTMLInputElement>('[aria-label=First]').blur()
    press('Shift+Tab')
    expect(document.activeElement).toBe($('[aria-label=Last]'))
  })

  it('says so when nothing on the page can take focus', () => {
    document.body.innerHTML = '<p>Just text</p>'
    expect(press('Tab')).toEqual({ text: 'Nothing on the page can take focus.', isError: false })
  })
})

describe('Backspace and Delete', () => {
  it('remove the character beside the caret, or the selection, and tell the page', () => {
    document.body.innerHTML = '<input aria-label="Q" value="boots">'
    const input = $<HTMLInputElement>('input')
    const typed = vi.fn()
    input.addEventListener('input', typed)
    input.focus()
    input.setSelectionRange(5, 5)
    expect(press('Backspace')).toEqual({ text: 'Pressed Backspace.', isError: false })
    expect(input.value).toBe('boot')
    input.setSelectionRange(0, 0)
    press('Delete')
    expect(input.value).toBe('oot')
    input.setSelectionRange(0, 2)
    press('Backspace')
    expect(input.value).toBe('t')
    expect(typed).toHaveBeenCalledTimes(3)
  })

  it('do nothing past either end of the text', () => {
    document.body.innerHTML = '<textarea aria-label="Note">ab</textarea>'
    const area = $<HTMLTextAreaElement>('textarea')
    area.focus()
    area.setSelectionRange(0, 0)
    press('Backspace')
    expect(area.value).toBe('ab')
    area.setSelectionRange(2, 2)
    press('Delete')
    expect(area.value).toBe('ab')
  })

  it('edit an email field, which has no caret API', () => {
    document.body.innerHTML = '<input type="email" aria-label="Email" value="sam@offgrid.testx">'
    const input = $<HTMLInputElement>('input')
    input.focus()
    expect(press('Backspace')).toEqual({ text: 'Pressed Backspace.', isError: false })
    expect(input.value).toBe('sam@offgrid.test')
  })

  it('never edit a password field', () => {
    document.body.innerHTML = '<input type="password" aria-label="Password" value="secret">'
    const input = $<HTMLInputElement>('input')
    input.focus()
    const result = press('Backspace')
    expect(result.isError).toBe(true)
    expect(result.text).toMatch(/password/)
    expect(input.value).toBe('secret')
  })

  it('outside a text field only reach the page, and say so', () => {
    document.body.innerHTML = '<button>B</button>'
    $<HTMLButtonElement>('button').focus()
    expect(press('Backspace').text).toMatch(NOT_PERFORMED)
  })
})

describe('arrow keys', () => {
  it('step a select one choice at a time, stopping at the ends', () => {
    document.body.innerHTML =
      '<select aria-label="Size"><option>Small</option><option>Medium</option><option>Large</option></select>'
    const select = $<HTMLSelectElement>('select')
    const changed = vi.fn()
    select.addEventListener('change', changed)
    select.focus()
    expect(press('ArrowDown')).toEqual({ text: 'Chose "Medium".', isError: false })
    press('ArrowRight')
    press('ArrowDown')
    expect(select.value).toBe('Large')
    press('ArrowUp')
    expect(select.value).toBe('Medium')
    press('ArrowLeft')
    press('ArrowLeft')
    expect(select.value).toBe('Small')
    expect(changed).toHaveBeenCalled()
  })

  it('anywhere else only reach the page, and say so', () => {
    document.body.innerHTML = '<input aria-label="Q" value="ab">'
    $<HTMLInputElement>('input').focus()
    const result = press('ArrowLeft')
    expect(result.isError).toBe(false)
    expect(result.text).toMatch(NOT_PERFORMED)
  })
})

describe('Enter', () => {
  it('submits the form of a focused text field', () => {
    document.body.innerHTML = '<form><input aria-label="Search"></form>'
    const submitted = vi.fn((e: Event) => e.preventDefault())
    $('form').addEventListener('submit', submitted)
    $<HTMLInputElement>('input').focus()
    expect(press('Enter').text).toBe('Pressed Enter and submitted the form.')
    expect(submitted).toHaveBeenCalledTimes(1)
  })

  it('activates a focused button or link, as a browser does', () => {
    document.body.innerHTML = '<button type="button">Add to cart</button><a href="#done">Go</a>'
    const clicked = vi.fn()
    $('button').addEventListener('click', clicked)
    $<HTMLButtonElement>('button').focus()
    expect(press('Enter')).toEqual({ text: 'Pressed Enter on "Add to cart".', isError: false })
    expect(clicked).toHaveBeenCalledTimes(1)

    const followed = vi.fn((e: Event) => e.preventDefault())
    $('a').addEventListener('click', followed)
    $<HTMLAnchorElement>('a').focus()
    press('Enter')
    expect(followed).toHaveBeenCalledTimes(1)
  })

  it('on a plain button inside a form clicks it and does not submit the form', () => {
    document.body.innerHTML =
      '<form><input aria-label="Qty"><button type="button">Plus</button></form>'
    const submitted = vi.fn((e: Event) => e.preventDefault())
    const clicked = vi.fn()
    $('form').addEventListener('submit', submitted)
    $('button').addEventListener('click', clicked)
    $<HTMLButtonElement>('button').focus()
    press('Enter')
    expect(clicked).toHaveBeenCalledTimes(1)
    expect(submitted).not.toHaveBeenCalled()
  })

  it('in a textarea starts a new line instead of submitting', () => {
    document.body.innerHTML = '<form><textarea aria-label="Note">Hi</textarea></form>'
    const submitted = vi.fn((e: Event) => e.preventDefault())
    $('form').addEventListener('submit', submitted)
    const area = $<HTMLTextAreaElement>('textarea')
    area.focus()
    area.setSelectionRange(2, 2)
    expect(press('Enter').isError).toBe(false)
    expect(area.value).toBe('Hi\n')
    expect(submitted).not.toHaveBeenCalled()
  })

  it('with nothing to act on only reaches the page, and says so', () => {
    document.body.innerHTML = '<p>Text</p>'
    expect(press('Enter').text).toMatch(NOT_PERFORMED)
  })
})

describe('a key the page handles itself', () => {
  it('reports the page took it and performs no default action', () => {
    document.body.innerHTML = '<form><input aria-label="Search" value="ab"></form>'
    const input = $<HTMLInputElement>('input')
    const submitted = vi.fn((e: Event) => e.preventDefault())
    $('form').addEventListener('submit', submitted)
    input.addEventListener('keydown', (e) => e.preventDefault())
    input.focus()
    expect(press('Enter')).toEqual({ text: 'Pressed Enter; the page handled it.', isError: false })
    expect(press('Backspace').text).toBe('Pressed Backspace; the page handled it.')
    expect(input.value).toBe('ab')
    expect(submitted).not.toHaveBeenCalled()
  })

  it('sends any other key to the page and says the browser action did not run', () => {
    document.body.innerHTML = '<input aria-label="Q">'
    const seen: string[] = []
    const input = $<HTMLInputElement>('input')
    for (const type of ['keydown', 'keypress', 'keyup']) {
      input.addEventListener(type, (e) => seen.push(`${e.type}:${(e as KeyboardEvent).key}`))
    }
    input.focus()
    expect(press('Escape').text).toMatch(NOT_PERFORMED)
    expect(seen).toEqual(['keydown:Escape', 'keypress:Escape', 'keyup:Escape'])
  })
})
