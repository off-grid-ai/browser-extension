import { describe, expect, it } from 'vitest'
import { GATE_STEP_LABEL, gateNotice, vaultGate, waitsForDesktop, type VaultGate } from './gate'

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

describe('gateNotice', () => {
  it('says nothing about an open vault', () => {
    expect(gateNotice('unlocked')).toBeNull()
  })

  it('gives every blocked state one line and one step with a label', () => {
    const blocked: VaultGate[] = [
      'locked',
      'not_paired',
      'not_initialized',
      'pro_required',
      'desktop_unavailable',
      'vault_unavailable',
      'unreachable'
    ]
    for (const gate of blocked) {
      const notice = gateNotice(gate)
      expect(notice?.text.length).toBeGreaterThan(10)
      expect(notice?.text).not.toMatch(/\n/)
      expect(GATE_STEP_LABEL[notice!.step]).toBeTruthy()
    }
  })

  it('sends each state to the step that fixes it', () => {
    expect(gateNotice('locked')?.step).toBe('unlock')
    expect(gateNotice('not_paired')?.step).toBe('pair')
    expect(gateNotice('not_initialized')?.step).toBe('open-vault')
    expect(gateNotice('desktop_unavailable')?.step).toBe('open-desktop')
    expect(gateNotice('unreachable')).toEqual({
      text: 'Could not reach your Off Grid AI vault.',
      step: 'retry'
    })
  })

  it('waits on Desktop only for steps that open its vault window', () => {
    expect(waitsForDesktop('unlock')).toBe(true)
    expect(waitsForDesktop('open-vault')).toBe(true)
    expect(waitsForDesktop('open-desktop')).toBe(false)
    expect(waitsForDesktop('retry')).toBe(false)
    expect(waitsForDesktop('pair')).toBe(false)
  })
})
