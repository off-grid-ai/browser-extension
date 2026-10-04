import { describe, expect, it } from 'vitest'
import { vaultGate } from './gate'

describe('vaultGate', () => {
  it('passes a status through', () => {
    expect(vaultGate({ id: 'a', type: 'status', state: 'locked' })).toBe('locked')
  })

  it.each(['pro_required', 'not_paired', 'desktop_unavailable', 'vault_unavailable'])(
    'names a %s denial',
    (reason) => {
      expect(vaultGate({ id: 'a', type: 'denied', reason })).toBe(reason)
    }
  )

  it('anything else is unreachable', () => {
    expect(vaultGate(null)).toBe('unreachable')
    expect(vaultGate({ id: 'a', type: 'denied', reason: 'locked' })).toBe('unreachable')
    expect(vaultGate({ id: 'a', type: 'error', message: 'x' })).toBe('unreachable')
  })
})
