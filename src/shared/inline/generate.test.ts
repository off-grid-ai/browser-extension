import { describe, expect, it, vi } from 'vitest'
import { generateInline } from './generate'
import { DEFAULT_SUGGEST, suggestOptions } from './suggest'
import { SUGGEST_COPY, suggestionFor } from './view-model'
import type { VaultResponse } from '../vault/types'

const frame = { url: 'https://login.example.com/signup', topUrl: 'https://example.com' }

describe('inline Desktop generation', () => {
  it('calls Desktop with saved choices, not page values', async () => {
    const prefs = { ...DEFAULT_SUGGEST, length: 32, symbols: false }
    const savedOptions = vi.fn(async () => prefs)
    const vault = vi.fn(async (): Promise<VaultResponse> => ({
      id: 'reply',
      type: 'password',
      password: 'desktop-password'
    }))
    const result = await generateInline(frame, { savedOptions, vault })
    expect(savedOptions).toHaveBeenCalledOnce()
    expect(vault).toHaveBeenCalledWith({
      id: expect.any(String),
      type: 'generatePassword',
      spec: { mode: 'random', ...suggestOptions(prefs) }
    })
    expect(suggestionFor(result)).toEqual({ password: 'desktop-password', note: undefined })
  })

  it.each([
    { url: 'https://other.test', topUrl: frame.topUrl },
    { url: 'http://example.com', topUrl: frame.topUrl },
    { url: frame.url, topUrl: '' }
  ])('refuses an unsafe frame before reading options or calling Desktop: %j', async (sender) => {
    const savedOptions = vi.fn(async () => DEFAULT_SUGGEST)
    const vault = vi.fn()
    expect(await generateInline(sender, { savedOptions, vault })).toEqual({
      note: SUGGEST_COPY.crossSite
    })
    expect(vault).not.toHaveBeenCalled()
    expect(savedOptions).not.toHaveBeenCalled()
  })

  it.each(['locked', 'not_paired', 'desktop_unavailable'] as const)(
    'shows a message without a password when Desktop returns %s',
    async (reason) => {
      const result = await generateInline(frame, {
        savedOptions: async () => undefined,
        vault: async () => ({ id: 'reply', type: 'denied', reason })
      })
      expect(suggestionFor(result)).toEqual({ password: '', note: SUGGEST_COPY.unavailable })
    }
  )

  it('shows the message on a failed bridge call or missing reply', async () => {
    const result = await generateInline(frame, {
      savedOptions: async () => undefined,
      vault: async () => {
        throw new Error('unreachable')
      }
    })
    expect(suggestionFor(result)).toEqual(suggestionFor(null))
    expect(suggestionFor({ password: '' })).toEqual(suggestionFor(null))
  })
})
