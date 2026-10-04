import { describe, expect, it } from 'vitest'
import { ALL_SITES, DEBUGGER, taskMode, taskPermission } from './task-access'

describe('taskMode', () => {
  it('uses the debugger where the build offers it, the page path otherwise', () => {
    expect(taskMode(['storage', 'debugger'])).toBe('cdp')
    expect(taskMode(['storage'])).toBe('page')
  })

  it('asks for debugger on Chromium and all-sites access on Firefox, nothing else', () => {
    expect(taskPermission('cdp')).toBe(DEBUGGER)
    expect(taskPermission('page')).toBe(ALL_SITES)
    expect(ALL_SITES).toEqual({ origins: ['<all_urls>'] })
  })
})
