import { expect, it } from 'vitest'
import { runFailure } from './run-failure'
import { DesktopRequestError } from './link'
import { ERROR_COPY, GENERIC_DESKTOP_ERROR, Unauthorized } from './desktop-errors'

it('clears and hides a missing resumed run', () => {
  expect(runFailure(new DesktopRequestError('run_not_found'), { phase: 'resume' })).toEqual({
    clear: true,
    silent: true,
    message: ERROR_COPY.run_not_found
  })
})
it('rolls back a 401 before acceptance', () => {
  expect(runFailure(new Unauthorized(), { phase: 'start' })).toEqual({
    clear: true,
    silent: false,
    message: ERROR_COPY.unauthorized
  })
})
it('rolls back a Desktop rejection', () => {
  expect(runFailure(new DesktopRequestError('invalid'), { phase: 'start' }).clear).toBe(true)
})
it('keeps the address after acceptance or an uncertain transport failure', () => {
  expect(runFailure(new Unauthorized(), { phase: 'start', accepted: true }).clear).toBe(false)
  expect(runFailure(new Error(''), { phase: 'start' })).toEqual({
    clear: false,
    silent: false,
    message: GENERIC_DESKTOP_ERROR
  })
  expect(runFailure(new Unauthorized(), { phase: 'resume' }).clear).toBe(false)
})
