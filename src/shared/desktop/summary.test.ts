import { describe, expect, it } from 'vitest'
import { browserTasksHint, featureRows, shouldAskBrowserTasks } from './summary'

const PRO = {
  pro: true,
  chats: true,
  tools: true,
  connectors: true,
  vault: true,
  writing: true,
  browserTasks: true
}
const READY = { vault: 'unlocked', allSites: true } as const
const notes = (rows: ReturnType<typeof featureRows>) =>
  Object.fromEntries(rows.map((r) => [r.label, r.on ? 'on' : r.note]))

describe('featureRows', () => {
  it('Free: every feature says Pro, with no step', () => {
    const rows = featureRows({ ...PRO, pro: false }, READY)
    expect(rows.map((r) => [r.label, r.on, r.note, r.step])).toEqual([
      ['Chats in the desktop chat list', false, 'Off Grid AI Pro', undefined],
      ['Connectors', false, 'Off Grid AI Pro', undefined],
      ['Desktop tools', false, 'Off Grid AI Pro', undefined],
      ['Vault', false, 'Off Grid AI Pro', undefined],
      ['Writing', false, 'Off Grid AI Pro', undefined],
      ['Web tasks in this browser', false, 'Off Grid AI Pro', undefined]
    ])
  })

  it('Pro with everything ready: all on', () => {
    expect(featureRows(PRO, READY).every((r) => r.on && !r.note && !r.step)).toBe(true)
  })

  it('a vault that is not set up opens the Vault screen', () => {
    const vault = featureRows(PRO, { ...READY, vault: 'not_initialized' }).find(
      (r) => r.label === 'Vault'
    )
    expect(vault).toEqual({
      label: 'Vault',
      on: false,
      note: 'Not set up',
      step: { label: 'Set up', to: 'vault' }
    })
    // Locked is set up; unknown trusts the desktop's flag.
    expect(notes(featureRows(PRO, { ...READY, vault: 'locked' })).Vault).toBe('on')
    expect(notes(featureRows(PRO, { ...READY, vault: null })).Vault).toBe('on')
  })

  it('no connectors opens Settings > Connectors', () => {
    const row = featureRows({ ...PRO, connectors: false }, READY)[1]
    expect(row?.step).toEqual({ label: 'Add', to: 'connectors' })
  })

  it('a Pro desktop missing a handler is an older desktop, never "off in the desktop"', () => {
    const rows = featureRows({ ...PRO, chats: false, vault: false, writing: false }, READY)
    const n = notes(rows)
    expect(n['Chats in the desktop chat list']).toBe('Update Off Grid AI Desktop')
    expect(n.Vault).toBe('Update Off Grid AI Desktop')
    expect(n.Writing).toBe('Update Off Grid AI Desktop')
    // An older desktop that does not send `writing` at all.
    const { writing: _w, ...older } = PRO
    expect(notes(featureRows(older, READY)).Writing).toBe('Update Off Grid AI Desktop')
    expect(rows.some((r) => r.note === 'Off in the desktop')).toBe(false)
  })

  it("web tasks: the desktop setting, then this browser's access, both from Settings > Tasks", () => {
    const elsewhere = featureRows({ ...PRO, browserTasks: false }, READY)[5]
    expect(elsewhere).toMatchObject({
      on: false,
      note: 'Desktop uses its own browser',
      step: { to: 'tasks' }
    })
    const noAccess = featureRows(PRO, { ...READY, allSites: false })[5]
    expect(noAccess).toMatchObject({ on: false, note: 'Needs site access', step: { to: 'tasks' } })
  })
})

describe('browserTasksHint', () => {
  it('words each state', () => {
    expect(browserTasksHint({ granted: false, desktopWants: true })).toMatch(/access to all sites/)
    expect(browserTasksHint({ granted: true, desktopWants: true })).toMatch(/^On\./)
    expect(browserTasksHint({ granted: true, desktopWants: false })).toMatch(/Default browser/)
  })

  it('with "Use this browser" in the row, does not send the user to the desktop', () => {
    const hint = browserTasksHint({ granted: true, desktopWants: false, canUseHere: true })
    expect(hint).toMatch(/its own browser/)
    expect(hint).not.toMatch(/in Off Grid AI Desktop to use it/)
  })
})

describe('shouldAskBrowserTasks', () => {
  it('asks only while the desktop waits on this browser for access never asked before', () => {
    const base = { desktopWants: true, granted: false, asked: false }
    expect(shouldAskBrowserTasks(base)).toBe(true)
    expect(shouldAskBrowserTasks({ ...base, asked: true })).toBe(false)
    expect(shouldAskBrowserTasks({ ...base, granted: true })).toBe(false)
    // Still checking: no flash of the ask.
    expect(shouldAskBrowserTasks({ ...base, granted: null })).toBe(false)
    expect(shouldAskBrowserTasks({ ...base, desktopWants: false })).toBe(false)
  })
})
