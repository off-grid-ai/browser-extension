import { describe, expect, it } from 'vitest'
import { parseTaskState } from './task-state'

describe('parseTaskState', () => {
  it('reads the plan, phase, steps and action the desktop reports', () => {
    expect(
      parseTaskState({
        taskId: 't1',
        status: 'running',
        summary: '',
        plan: ['Open the shop', 'Search for boots'],
        phase: 1,
        steps: ['opened the shop'],
        action: 'Typing boots'
      })
    ).toEqual({
      taskId: 't1',
      status: 'running',
      summary: '',
      plan: ['Open the shop', 'Search for boots'],
      phase: 1,
      steps: ['opened the shop'],
      action: 'Typing boots'
    })
  })

  it('reads an older desktop, which sends status and summary only, as no progress yet', () => {
    expect(parseTaskState({ status: 'done', summary: 'Synthetic Outfitters' })).toEqual({
      taskId: '',
      status: 'done',
      summary: 'Synthetic Outfitters',
      plan: [],
      phase: -1,
      steps: [],
      action: ''
    })
  })

  it('drops what is malformed and bounds what is long', () => {
    const s = parseTaskState({
      status: 'running',
      plan: ['a', 3, null, 'b'],
      phase: 9,
      steps: Array.from({ length: 20 }, (_, i) => `s${i}`),
      action: 'x'.repeat(1000)
    })
    expect(s?.plan).toEqual(['a', 'b'])
    expect(s?.phase).toBe(-1)
    expect(s?.steps).toHaveLength(6)
    expect(s?.steps.at(-1)).toBe('s19')
    expect(s?.action).toHaveLength(400)
  })

  it('is null for no task, or anything without a status', () => {
    expect(parseTaskState(null)).toBeNull()
    expect(parseTaskState({ summary: 'x' })).toBeNull()
    expect(parseTaskState('done')).toBeNull()
  })
})
