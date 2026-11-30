import { describe, expect, it } from 'vitest'
import { NOT_HTTPS_COPY, siteProblem } from './site-problem'

describe('siteProblem', () => {
  it('has nothing to say about a page that can be filled', () => {
    expect(siteProblem({ ok: true, origin: 'https://a.test' })).toBeNull()
  })

  it('names a page that is not HTTPS', () => {
    expect(siteProblem({ ok: true, origin: null })).toEqual({ text: NOT_HTTPS_COPY })
  })

  it('keeps the scan reason, and marks the one access fixes', () => {
    expect(siteProblem({ ok: false, reason: 'This is a browser page.' })).toEqual({
      text: 'This is a browser page.'
    })
    expect(siteProblem({ ok: false, reason: 'Needs access.', needsAccess: true })).toEqual({
      text: 'Needs access.',
      needsAccess: true
    })
  })
})
