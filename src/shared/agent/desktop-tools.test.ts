import { describe, expect, it } from 'vitest'
import type { DesktopTool } from '../desktop/link'
import { desktopToolsForRun, MAX_DESCRIPTION, namesTaskTool } from './desktop-tools'

const tool = (name: string, description = `Does ${name}.`): DesktopTool => ({
  name,
  description,
  parameters: { type: 'object' },
  source: 'native'
})

const CATALOG = [
  tool('open_url', 'Open a URL in the default browser.'),
  tool('computer_use', 'Control the computer screen.'),
  tool('web_use', 'Run a web task in a browser.'),
  tool('calendar_create_event', 'Create a calendar event with a title and time.'),
  tool('mail_send', 'Send an email message.')
]
const names = (webUse: boolean) => desktopToolsForRun(CATALOG, { webUse }).map((t) => t.name)

describe('desktopToolsForRun', () => {
  it('offers every tool the desktop has on when it can work in this tab', () => {
    // Reported: Agent mode did not know it had the desktop's tools; it got six picked by words.
    expect(names(true)).toEqual(CATALOG.map((t) => t.name))
  })

  it('leaves out the tools that would drive another browser when it cannot', () => {
    expect(names(false)).toEqual(['computer_use', 'calendar_create_event', 'mail_send'])
  })

  it('does not cap the count, only the description length', () => {
    const many = Array.from({ length: 20 }, (_, i) =>
      tool(`event_${i}`, `Event tool ${'x'.repeat(400)}`)
    )
    const out = desktopToolsForRun(many, { webUse: true })
    expect(out).toHaveLength(20)
    expect(Math.max(...out.map((t) => t.description.length))).toBe(MAX_DESCRIPTION)
  })
})

describe('namesTaskTool', () => {
  it('is true when the user names a desktop task tool', () => {
    // Found against the real desktop: told to call web_use, a 2B model used navigate instead.
    expect(namesTaskTool('Call the web_use tool with the goal: open x')).toBe(true)
    expect(namesTaskTool('use computer_use to open Settings')).toBe(true)
    expect(namesTaskTool('find boots on this page')).toBe(false)
  })
})
