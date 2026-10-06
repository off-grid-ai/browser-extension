import { describe, expect, it } from 'vitest'
import { createStubSettings } from './stub-settings'

describe('the demo desktop settings', () => {
  it('merges a section and keeps the rest', () => {
    const s = createStubSettings()
    s.write('tasks', { web: { browserTarget: 'default_browser' } })
    expect(s.read('tasks').web).toMatchObject({ browserTarget: 'default_browser', context: 'auto' })
    expect(s.read('tasks').computer.enabledRails).toEqual(['vision'])
    s.write('image', { steps: 10 })
    expect(s.read('image')).toMatchObject({ steps: 10, size: 512 })
  })

  it('flips one tool, and adds, toggles and removes connectors', () => {
    const s = createStubSettings()
    s.write('tools', { tool: { name: 'send_email', enabled: true } })
    s.write('tools', { enabled: false })
    expect(s.read('tools')).toMatchObject({ enabled: false })
    expect(s.read('tools').tools.find((t) => t.name === 'send_email')?.enabled).toBe(true)
    s.write('connectors', { add: { name: 'Docs', url: 'https://docs.test/mcp' } })
    const added = s.read('connectors').connectors.at(-1)!
    expect(added).toMatchObject({ name: 'Docs', enabled: true })
    s.write('connectors', { setEnabled: { id: added.id, enabled: false } })
    expect(s.read('connectors').connectors.at(-1)?.enabled).toBe(false)
    s.write('connectors', { remove: 'demo-notes' })
    // The demo desktop's accounts stay; the plain connector went.
    expect(
      s
        .read('connectors')
        .connectors.filter((c) => !c.liveOnly)
        .map((c) => c.name)
    ).toEqual(['Docs'])
    s.write('connectors', { remove: 'demo-google' })
    expect(s.read('connectors').connectors.some((c) => c.id === 'demo-google')).toBe(false)
  })

  it('hands out copies, so a caller cannot change it in place', () => {
    const s = createStubSettings()
    ;(s.read('voice') as { voice: string }).voice = 'changed'
    expect(s.read('voice').voice).toBe('af_heart')
  })
})
