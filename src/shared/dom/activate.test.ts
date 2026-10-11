// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { activate, SKIPPED_SCRIPT_NOTE } from './activate'
import { performAction, snapshotPage } from '../agent/snapshot'

function link(href: string | null): { el: HTMLAnchorElement; onClick: ReturnType<typeof vi.fn> } {
  const el = document.createElement('a')
  if (href !== null) el.setAttribute('href', href)
  el.textContent = 'More Signup Options'
  const onClick = vi.fn((e: Event) => {
    // The href is set aside only for the click itself.
    expect((e.currentTarget as HTMLElement).hasAttribute('href')).toBe(
      href === null || !/^javascript:/i.test(href)
    )
  })
  el.addEventListener('click', onClick)
  document.body.append(el)
  return { el, onClick }
}

describe('activate', () => {
  it("runs a javascript:void(0) link's click handler without running its URL", () => {
    for (const href of [
      'javascript:void(0)',
      'javascript:void 0;',
      'javascript:;',
      'JavaScript:'
    ]) {
      const { el, onClick } = link(href)
      expect(activate(el)).toEqual({ skippedScript: false })
      expect(onClick).toHaveBeenCalledOnce()
      expect(el.getAttribute('href')).toBe(href)
    }
  })

  it('says when the link had real script of its own that was not run', () => {
    const { el, onClick } = link('javascript:openSignup()')
    expect(activate(el)).toEqual({ skippedScript: true })
    expect(onClick).toHaveBeenCalledOnce()
    expect(el.getAttribute('href')).toBe('javascript:openSignup()')
  })

  it('clicks everything else as it is', () => {
    const { el, onClick } = link('#signup')
    expect(activate(el)).toEqual({ skippedScript: false })
    const button = document.createElement('button')
    const pressed = vi.fn()
    button.addEventListener('click', pressed)
    expect(activate(button)).toEqual({ skippedScript: false })
    expect(onClick).toHaveBeenCalledOnce()
    expect(pressed).toHaveBeenCalledOnce()
  })
})

describe('the agent clicking a javascript: link', () => {
  it("runs the page's handler, raises no CSP error, and says when the link's own script was skipped", () => {
    document.body.innerHTML = `<a href="javascript:void(0)">More Signup Options</a><a href="javascript:openSignup()">Sign up</a>`
    const handled = vi.fn()
    document.querySelector('a')?.addEventListener('click', handled)
    snapshotPage(document, () => true)
    expect(performAction(document, { tool: 'click', id: 1 })).toMatchObject({
      ok: true,
      message: 'Clicked "More Signup Options".'
    })
    expect(handled).toHaveBeenCalledOnce()
    expect(performAction(document, { tool: 'click', id: 2 }).message).toBe(
      `Clicked "Sign up".${SKIPPED_SCRIPT_NOTE}`
    )
  })
})
