// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { offerBody } from './inline-suggest-view'
import { make, onPress } from './inline-view'

function render(login?: { username: string; password: string; update?: boolean }) {
  const saved: { username: string; password: string }[] = []
  let dismissed = false
  document.body.replaceChildren(
    ...offerBody({ make, onPress }, 'Save this password?', {
      ...(login ? { login } : {}),
      onSave: (_e, value) => saved.push(value),
      onDismiss: () => {
        dismissed = true
      }
    })
  )
  const input = (label: string) =>
    document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!
  const button = (text: string) =>
    [...document.querySelectorAll('button')].find((b) => b.textContent === text)!
  return { saved, dismissed: () => dismissed, input, button }
}

function type(input: HTMLInputElement, value: string): void {
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('the save offer', () => {
  beforeEach(() => document.body.replaceChildren())

  it('offers to open Desktop beside Save only when Desktop is away', () => {
    let opened = 0
    const choices = {
      login: { username: 'sam@offgrid.test', password: 'Typed-pass1' },
      onSave: () => undefined,
      onDismiss: () => undefined
    }
    const labels = () => [...document.querySelectorAll('.btns button')].map((b) => b.textContent)
    document.body.replaceChildren(...offerBody({ make, onPress }, 'Save?', choices))
    expect(labels()).toEqual(['Save', 'Not now'])
    document.body.replaceChildren(
      ...offerBody({ make, onPress }, 'Open Desktop to save.', {
        ...choices,
        onOpenDesktop: () => opened++
      })
    )
    expect(labels()).toEqual(['Save', 'Not now', 'Open Off Grid AI Desktop'])
    document.querySelector<HTMLButtonElement>('.btns button:last-child')!.click()
    expect(opened).toBe(1)
  })

  it('shows the submitted username and a hidden password the user can reveal', () => {
    const view = render({ username: 'sam@offgrid.test', password: 'Typed-pass1' })
    expect(view.input('Username').value).toBe('sam@offgrid.test')
    const password = view.input('Password')
    expect(password.value).toBe('Typed-pass1')
    expect(password.type).toBe('password')
    view.button('Show').click()
    expect(password.type).toBe('text')
    view.button('Hide').click()
    expect(password.type).toBe('password')
  })

  it('saves what the user corrected, not what the page submitted', () => {
    const view = render({ username: 'sam', password: 'Typed-pass1' })
    type(view.input('Username'), 'sam@offgrid.test')
    type(view.input('Password'), 'Corrected-pass2')
    view.button('Save').click()
    expect(view.saved).toEqual([{ username: 'sam@offgrid.test', password: 'Corrected-pass2' }])
  })

  it('offers Update for a changed password, and will not save an empty one', () => {
    const view = render({ username: 'sam', password: 'Typed-pass1', update: true })
    type(view.input('Password'), '')
    view.button('Update').click()
    expect(view.saved).toEqual([])
    expect(document.body.textContent).toContain('Enter the password to save.')
  })

  it('Not now dismisses without saving', () => {
    const view = render({ username: 'sam', password: 'Typed-pass1' })
    view.button('Not now').click()
    expect(view.dismissed()).toBe(true)
    expect(view.saved).toEqual([])
  })
})
