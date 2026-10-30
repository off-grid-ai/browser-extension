import { describe, expect, it } from 'vitest'
import { finishedText, grammarDue } from './schedule'

describe('finishedText and grammarDue', () => {
  it('sends only finished sentences to the grammar model', () => {
    expect(finishedText('One done. Two is still bein')).toBe('One done.')
    expect(finishedText('He said "stop." Then')).toBe('He said "stop."')
    expect(finishedText('first line\nsecond')).toBe('first line\n')
    expect(finishedText('nothing finished')).toBe('')
  })

  it('asks again only when the finished part changed', () => {
    expect(grammarDue('One done. Two', '')).toBe('One done.')
    expect(grammarDue('One done. Two more', 'One done.')).toBeNull()
    expect(grammarDue('One done. Two more.', 'One done.')).toBe('One done. Two more.')
    expect(grammarDue('typing', '')).toBeNull()
  })
})
