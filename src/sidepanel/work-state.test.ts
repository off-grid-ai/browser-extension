import { describe, expect, it } from 'vitest'
import { WORK_LABEL, workState } from './work-state'

describe('workState', () => {
  it('is working while the answer streams, whatever else is set', () => {
    expect(workState({ streaming: true, error: 'x' })).toBe('working')
  })
  it('says stopped before failed when the user stopped it', () => {
    expect(workState({ stopped: true, error: 'Stopped' })).toBe('stopped')
  })
  it('is failed when the turn ended in an error', () => {
    expect(workState({ error: 'Gateway down' })).toBe('failed')
  })
  it('is done otherwise', () => {
    expect(workState({})).toBe('done')
  })
  it('words each state as the desktop does', () => {
    expect(Object.values(WORK_LABEL)).toEqual([
      'Working',
      'Work stopped',
      'Work failed',
      'Work done'
    ])
  })
})
