import { describe, expect, it } from 'vitest'
import { parseTaskRoles } from './task-roles'

describe('parseTaskRoles', () => {
  it("keeps the desktop's lineups and badges as sent, and drops malformed parts", () => {
    const view = parseTaskRoles(
      JSON.stringify({
        tasks: [
          {
            task: 'web_use',
            taskLabel: 'Web Use',
            strategyLabel: 'Decision + Reasoning',
            slots: [
              {
                role: 'decision',
                label: 'Decision model',
                does: 'Picks each next action',
                modelId: 'jev',
                modelName: 'Jev',
                remote: true
              },
              { role: 'boss', label: 'x', does: 'x', modelId: 'x', modelName: 'x' }
            ]
          },
          { task: 'chat', taskLabel: 'Chat', slots: [] }
        ],
        badges: { jev: 'Decision model · Web Use', bad: 3 }
      })
    )
    expect(view.tasks).toHaveLength(1)
    expect(view.tasks[0]?.slots.map((s) => s.label)).toEqual(['Decision model'])
    expect(view.badges).toEqual({ jev: 'Decision model · Web Use' })
  })

  it('refuses a body with no lineups', () => {
    expect(() => parseTaskRoles('{}')).toThrow()
  })
})
