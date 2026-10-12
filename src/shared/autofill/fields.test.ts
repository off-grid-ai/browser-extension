// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  captureSubmission,
  classifyForm,
  detectForm,
  detectForms,
  fieldFor,
  isNewLoginForm,
  newLoginUsername,
  snapshotField,
  type DetectedForm,
  type FillableElement
} from './fields'
import { canFillField } from './safety'

function page(html: string): Document {
  document.body.innerHTML = html
  return document
}

const roles = (f: DetectedForm | undefined): string[] => (f ? f.fields.map((x) => x.role) : [])
const formEl = (sel = 'form'): HTMLFormElement => {
  const f = document.querySelector<HTMLFormElement>(sel)
  if (!f) {
    throw new Error('no form')
  }
  return f
}

describe('detectForms: classification', () => {
  it('login form with autocomplete', () => {
    const [f] = detectForms(
      page(
        `<form><input autocomplete="username"><input type="password" autocomplete="current-password"><input type="submit"></form>`
      )
    )
    expect(f?.kind).toBe('login')
    expect(roles(f)).toEqual(['username', 'current-password'])
  })

  it('login form with no hints infers the username box before the password', () => {
    const [f] = detectForms(
      page(`<form><input name="q0"><input name="q1"><input type="password"></form>`)
    )
    expect(f?.kind).toBe('login')
    expect(roles(f)).toEqual(['username', 'current-password'])
    expect(f?.fields[0]?.el.getAttribute('name')).toBe('q1')
  })

  it('login with an email field keeps it as email (not re-inferred)', () => {
    const [f] = detectForms(page(`<form><input type="email"><input type="password"></form>`))
    expect(roles(f)).toEqual(['email', 'current-password'])
  })

  it('password first, nothing before it: no username inferred', () => {
    const [f] = detectForms(page(`<form><input type="password"><input name="q"></form>`))
    expect(roles(f)).toEqual(['current-password'])
  })

  it('username inference skips selects', () => {
    const [f] = detectForms(page(`<form><select name="zz"></select><input type="password"></form>`))
    expect(roles(f)).toEqual(['current-password'])
  })

  it('signup: two unlabelled password boxes become new + confirm', () => {
    const [f] = detectForms(
      page(`<form><input type="email"><input type="password"><input type="password"></form>`)
    )
    expect(f?.kind).toBe('signup')
    expect(roles(f)).toEqual(['email', 'new-password', 'confirm-password'])
  })

  it('signup: both boxes marked new-password, the second is demoted to confirm', () => {
    const [f] = detectForms(
      page(
        `<form><input autocomplete="username"><input type="password" autocomplete="new-password"><input type="password" autocomplete="new-password"></form>`
      )
    )
    expect(roles(f)).toEqual(['username', 'new-password', 'confirm-password'])
  })

  it('signup: single new-password box', () => {
    const [f] = detectForms(
      page(`<form><input type="email"><input type="password" autocomplete="new-password"></form>`)
    )
    expect(f?.kind).toBe('signup')
  })

  it('change-password: three unlabelled boxes are current, new, confirm', () => {
    const [f] = detectForms(
      page(`<form><input type="password"><input type="password"><input type="password"></form>`)
    )
    expect(f?.kind).toBe('change-password')
    expect(roles(f)).toEqual(['current-password', 'new-password', 'confirm-password'])
  })

  it('change-password: explicit current + one generic = new', () => {
    const [f] = detectForms(
      page(
        `<form><input type="password" autocomplete="current-password"><input type="password"></form>`
      )
    )
    expect(roles(f)).toEqual(['current-password', 'new-password'])
    expect(f?.kind).toBe('change-password')
  })

  it('more generic password boxes than slots fall back to confirm', () => {
    const [f] = detectForms(
      page(
        `<form><input type="password" autocomplete="current-password"><input type="password" autocomplete="new-password"><input type="password"><input type="password"></form>`
      )
    )
    expect(roles(f)).toEqual([
      'current-password',
      'new-password',
      'confirm-password',
      'confirm-password'
    ])
  })

  it('card form', () => {
    const [f] = detectForms(
      page(
        `<form><input autocomplete="cc-name"><input autocomplete="cc-number"><select autocomplete="cc-exp-month"></select><select autocomplete="cc-exp-year"></select><input autocomplete="cc-csc"></form>`
      )
    )
    expect(f?.kind).toBe('card')
    expect(roles(f)).toEqual(['cc-name', 'cc-number', 'cc-exp-month', 'cc-exp-year', 'cc-csc'])
  })

  it('address form', () => {
    const [f] = detectForms(
      page(
        `<form><input name="fullName"><input name="street"><input name="city"><input name="zip"><select name="country"></select></form>`
      )
    )
    expect(f?.kind).toBe('address')
  })

  it('contact-only form with three identity fields is an address form', () => {
    const [f] = detectForms(
      page(`<form><input name="fullName"><input type="email"><input name="phone"></form>`)
    )
    expect(f?.kind).toBe('address')
  })

  it('a lone email box (newsletter) is unknown, not login', () => {
    const [f] = detectForms(page(`<form><input type="email"></form>`))
    expect(f?.kind).toBe('unknown')
  })

  it('username-first step of a multi-step login is login', () => {
    const [f] = detectForms(page(`<form><input autocomplete="username"></form>`))
    expect(f?.kind).toBe('login')
  })

  it('ignores hidden, checkbox and submit inputs and forms with nothing recognised', () => {
    const forms = detectForms(
      page(`<form id="a"><input type="hidden" name="username"><input type="checkbox"><input name="q"></form>
            <form id="b"><input type="password"></form>`)
    )
    expect(forms).toHaveLength(1)
    expect(forms[0]?.form?.id).toBe('b')
  })

  it('groups formless fields into one pseudo-form with form null (SPA login)', () => {
    const forms = detectForms(
      page(`<div><input type="email"><input type="password"></div><form><input name="cvv"></form>`)
    )
    const formless = forms.find((f) => f.form === null)
    expect(formless?.kind).toBe('login')
    expect(forms.find((f) => f.form !== null)?.kind).toBe('card')
  })

  it('honours the form= attribute for inputs outside the form element', () => {
    const forms = detectForms(page(`<form id="f"></form><input form="f" type="password">`))
    expect(forms[0]?.form?.id).toBe('f')
  })

  it('fieldFor finds the first field with any of the roles', () => {
    const [f] = detectForms(page(`<form><input type="email"><input type="password"></form>`))
    expect(f && fieldFor(f, 'username', 'email')?.role).toBe('email')
    expect(f && fieldFor(f, 'cc-number')).toBeUndefined()
  })
})

describe('classifyForm', () => {
  it('card beats password roles', () => {
    expect(classifyForm(['cc-number', 'current-password'])).toBe('card')
  })
  it('generic password alone is login', () => {
    expect(classifyForm(['password'])).toBe('login')
  })
  it('one address anchor is enough', () => {
    expect(classifyForm(['postal-code'])).toBe('address')
  })
  it('empty is unknown', () => {
    expect(classifyForm([])).toBe('unknown')
  })
})

describe('detectForm', () => {
  it('analyses one specific form', () => {
    page(
      `<form id="x"><input autocomplete="username"><input type="password"><button>Go</button></form>`
    )
    expect(detectForm(formEl()).kind).toBe('login')
  })
})

describe('captureSubmission', () => {
  const fill = (sel: string, v: string): void => {
    const e = document.querySelector<HTMLInputElement>(sel)
    if (e) {
      e.value = v
    }
  }

  it('captures a login', () => {
    page(`<form><input id="u" autocomplete="username"><input id="p" type="password"></form>`)
    fill('#u', '  demo@example.com ')
    fill('#p', 'pw 1')
    expect(captureSubmission(formEl())).toEqual({
      username: 'demo@example.com',
      password: 'pw 1',
      isNew: false
    })
  })

  it('captures a signup with the new password, marked new', () => {
    page(
      `<form><input id="e" type="email"><input id="p1" type="password"><input id="p2" type="password"></form>`
    )
    fill('#e', 'demo@example.com')
    fill('#p1', 'newpw')
    fill('#p2', 'newpw')
    expect(captureSubmission(formEl())).toEqual({
      username: 'demo@example.com',
      password: 'newpw',
      isNew: true
    })
  })

  it('captures a change-password with the new password', () => {
    page(
      `<form><input id="a" type="password"><input id="b" type="password"><input id="c" type="password"></form>`
    )
    fill('#a', 'old')
    fill('#b', 'new')
    fill('#c', 'new')
    expect(captureSubmission(formEl())).toEqual({ username: '', password: 'new', isNew: true })
  })

  it('null when the password is empty', () => {
    page(`<form><input autocomplete="username" value="u"><input type="password"></form>`)
    expect(captureSubmission(formEl())).toBeNull()
  })

  it('null for a non-login form', () => {
    page(`<form><input autocomplete="cc-number" value="4111"></form>`)
    expect(captureSubmission(formEl())).toBeNull()
  })
})

describe('snapshotField', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  function setup(style = '', wrapperStyle = ''): HTMLInputElement {
    page(`<div style="${wrapperStyle}"><input id="f" type="password" style="${style}"></div>`)
    const input = document.getElementById('f') as HTMLInputElement
    vi.spyOn(input, 'getBoundingClientRect').mockReturnValue({
      x: 10,
      y: 20,
      left: 10,
      top: 20,
      width: 200,
      height: 30,
      right: 210,
      bottom: 50,
      toJSON: () => ({})
    })
    return input
  }

  it('captures geometry, style and viewport', () => {
    const input = setup()
    ;(document as { elementFromPoint?: unknown }).elementFromPoint = () => input
    const s = snapshotField(input)
    expect(s.rect).toEqual({ x: 10, y: 20, width: 200, height: 30 })
    expect(s.viewport).toEqual({ width: window.innerWidth, height: window.innerHeight })
    expect(s.visibility).toBe('visible')
    expect(s.effectiveOpacity).toBe(1)
    expect(s.elementAtCentreIsSelf).toBe(true)
    expect(s.disabled).toBe(false)
    expect(s.readOnly).toBe(false)
    expect(canFillField(s)).toEqual({ ok: true })
  })

  it('hit-tests at the centre of the field', () => {
    const input = setup()
    const spy = vi.fn(() => input)
    ;(document as { elementFromPoint?: unknown }).elementFromPoint = spy
    snapshotField(input)
    expect(spy).toHaveBeenCalledWith(110, 35)
  })

  it('an overlay at the centre makes the snapshot covered', () => {
    const input = setup()
    const decoy = document.createElement('div')
    document.body.appendChild(decoy)
    ;(document as { elementFromPoint?: unknown }).elementFromPoint = () => decoy
    expect(canFillField(snapshotField(input))).toEqual({ ok: false, reason: 'field_covered' })
  })

  it('a null hit is covered', () => {
    const input = setup()
    ;(document as { elementFromPoint?: unknown }).elementFromPoint = () => null
    expect(snapshotField(input).elementAtCentreIsSelf).toBe(false)
  })

  it('fails closed when elementFromPoint is unavailable', () => {
    const input = setup()
    ;(document as { elementFromPoint?: unknown }).elementFromPoint = undefined
    expect(snapshotField(input).elementAtCentreIsSelf).toBe(false)
  })

  it('multiplies ancestor opacity', () => {
    const input = setup('opacity: 0.8', 'opacity: 0.5')
    expect(snapshotField(input).effectiveOpacity).toBeCloseTo(0.4)
    expect(canFillField(snapshotField(input))).toMatchObject({ reason: 'field_transparent' })
  })

  it('reads display and visibility', () => {
    expect(snapshotField(setup('display: none')).display).toBe('none')
    expect(snapshotField(setup('visibility: hidden')).visibility).toBe('hidden')
  })

  it('reads disabled and readOnly', () => {
    const input = setup()
    input.disabled = true
    input.readOnly = true
    const s = snapshotField(input)
    expect(s.disabled).toBe(true)
    expect(s.readOnly).toBe(true)
  })

  it('a select is never read-only', () => {
    page(`<select id="s"></select>`)
    expect(snapshotField(document.getElementById('s') as FillableElement).readOnly).toBe(false)
  })

  it('hit-tests inside a shadow root against that root', () => {
    page(`<div id="host"></div>`)
    const host = document.getElementById('host') as HTMLElement
    const root = host.attachShadow({ mode: 'open' })
    const input = document.createElement('input')
    root.appendChild(input)
    ;(root as unknown as { elementFromPoint: unknown }).elementFromPoint = () => input
    ;(document as { elementFromPoint?: unknown }).elementFromPoint = () => host
    expect(snapshotField(input).elementAtCentreIsSelf).toBe(true)
  })

  it('a document without a window fails closed', () => {
    const doc = document.implementation.createHTMLDocument('x')
    const input = doc.createElement('input')
    doc.body.appendChild(input)
    const s = snapshotField(input)
    expect(canFillField(s).ok).toBe(false)
    expect(s.effectiveOpacity).toBe(0)
  })
})

describe('Bitwarden discovery cases', () => {
  it('#4 finds a login inside open shadow roots, but not past four levels', () => {
    document.body.innerHTML = '<div id="host"></div>'
    let root: ShadowRoot = (document.getElementById('host') as HTMLElement).attachShadow({
      mode: 'open'
    })
    root.innerHTML = '<form><input name="username"><input type="password" name="password"></form>'
    expect(detectForms(document.body).map((f) => f.kind)).toEqual(['login'])

    document.body.innerHTML = '<div id="h0"></div>'
    let host = document.getElementById('h0') as HTMLElement
    for (let depth = 1; depth <= 5; depth += 1) {
      root = host.attachShadow({ mode: 'open' })
      root.innerHTML = `<div id="h${depth}"></div>`
      host = root.getElementById(`h${depth}`) as HTMLElement
    }
    host.innerHTML = '<input type="password" name="password">'
    expect(detectForms(document.body)).toEqual([])
  })

  it('#27 a newsletter form is dropped; an email-first sign-in stays (as an unknown step)', () => {
    document.body.innerHTML = `
      <form><p>Get our newsletter</p><input type="email" name="email"><button>Subscribe</button></form>`
    expect(detectForms(document.body)).toEqual([])
    document.body.innerHTML = `
      <form><h2>Sign in</h2><input type="email" name="email"><button>Next</button></form>`
    expect(detectForms(document.body).map((f) => f.kind)).toEqual(['unknown'])
    document.body.innerHTML = `
      <form><h2>Sign in to manage your subscription</h2><input type="email" name="email"></form>`
    expect(detectForms(document.body).map((f) => f.kind)).toEqual(['unknown'])
  })
})

describe('newLoginUsername', () => {
  it('reads the email a sign-up form is for, so the vault saves the new login under it', () => {
    page(`
      <form>
        <input type="email" name="email" value=" pat@example.test ">
        <input type="password" autocomplete="new-password">
        <input type="password" autocomplete="new-password">
      </form>`)
    expect(newLoginUsername(document.body)).toBe('pat@example.test')
  })

  it('is empty with no sign-up form, or a blank username', () => {
    page(
      `<form><input name="username"><input type="password" autocomplete="current-password"></form>`
    )
    expect(newLoginUsername(document.body)).toBe('')
    page(
      `<form><input type="email" name="email"><input type="password" autocomplete="new-password"><input type="password" autocomplete="new-password"></form>`
    )
    expect(newLoginUsername(document.body)).toBe('')
  })

  it('offers the vault only on forms that make a new password', () => {
    expect(['signup', 'change-password'].map(isNewLoginForm)).toEqual([true, true])
    expect(['login', 'card', 'address', 'unknown'].some(isNewLoginForm)).toBe(false)
  })
})
