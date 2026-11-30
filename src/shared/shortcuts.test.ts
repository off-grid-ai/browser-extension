import { describe, expect, it } from 'vitest'
import {
  isMenuId,
  MENU,
  menuAllowed,
  menuFor,
  PENDING_PROMPT_TTL_MS,
  promptFor,
  readPendingPrompt,
  shortcutFill
} from './shortcuts'

describe('MENU', () => {
  it('offers vault fills on fields, questions and rewrites on selections, summaries on pages', () => {
    expect(MENU.map((m) => [m.id, m.contexts])).toEqual([
      ['fill-login', ['editable']],
      ['generate-password', ['editable']],
      ['ask-selection', ['selection']],
      ['rewrite-selection', ['selection']],
      ['summarize-page', ['page']]
    ])
  })
})

describe('promptFor', () => {
  it('quotes the selection', () => {
    expect(promptFor('ask-selection', '  quantum tunnelling ', 5)).toEqual({
      text: 'Explain this:\n\n"quantum tunnelling"',
      withPage: false,
      at: 5
    })
  })

  it('caps a huge selection', () => {
    const p = promptFor('ask-selection', 'x'.repeat(10_000), 0)
    expect(p?.text.length).toBeLessThan(4100)
  })

  it('needs a non-empty selection', () => {
    expect(promptFor('ask-selection', '   ', 0)).toBeNull()
    expect(promptFor('ask-selection', undefined, 0)).toBeNull()
  })

  it('summarizes with page context', () => {
    expect(promptFor('summarize-page', undefined, 1)).toMatchObject({ withPage: true })
  })

  it('queues nothing for vault entries', () => {
    expect(promptFor('fill-login', 'x', 0)).toBeNull()
    expect(promptFor('generate-password', 'x', 0)).toBeNull()
  })
})

describe('readPendingPrompt', () => {
  const ok = { text: 'hi', withPage: false, at: 1000 }

  it('reads a fresh prompt', () => {
    expect(readPendingPrompt(ok, 1000 + PENDING_PROMPT_TTL_MS)).toEqual(ok)
  })

  it('drops a stale one', () => {
    expect(readPendingPrompt(ok, 1001 + PENDING_PROMPT_TTL_MS)).toBeNull()
  })

  it.each([null, 'x', { ...ok, text: '' }, { ...ok, withPage: 'yes' }, { ...ok, at: '1' }])(
    'rejects %j',
    (raw) => {
      expect(readPendingPrompt(raw, 1000)).toBeNull()
    }
  )
})

describe('isMenuId', () => {
  it('knows its own ids only', () => {
    expect(isMenuId('fill-login')).toBe(true)
    expect(isMenuId('toString')).toBe(false)
  })
})

describe('fill-login shortcut', () => {
  it('fills the only saved login for the site', () => {
    expect(shortcutFill([{ uuid: 'a' }])).toEqual({ kind: 'fill', uuid: 'a' })
  })

  it('asks which login to use when the site has more than one', () => {
    expect(shortcutFill([{ uuid: 'a' }, { uuid: 'b' }])).toEqual({ kind: 'choose' })
  })

  it('does nothing when the site has no saved login', () => {
    expect(shortcutFill([])).toEqual({ kind: 'none' })
  })
})

describe('menuFor', () => {
  it('offers every entry while Vault and Scribe are on', () => {
    expect(menuFor({ vault: true, scribe: true })).toEqual(MENU)
  })

  it('leaves out the vault entries when Vault is off, and the rewrite when Scribe is off', () => {
    expect(menuFor({ vault: false, scribe: false }).map((m) => m.id)).toEqual([
      'ask-selection',
      'summarize-page'
    ])
    expect(menuAllowed('fill-login', { vault: false, scribe: true })).toBe(false)
    expect(menuAllowed('rewrite-selection', { vault: false, scribe: true })).toBe(true)
  })
})
