import { expect, it } from 'vitest'
import { taskLinkIdle } from './task-access'

it.each([
  [0, 0, false, true],
  [1, 0, false, false],
  [0, 1, false, false],
  [0, 0, true, false]
] as const)('link idle with held=%s, tabs=%s, pending=%s is %s', (held, tabs, pending, idle) => {
  expect(taskLinkIdle(held, tabs, pending)).toBe(idle)
})
