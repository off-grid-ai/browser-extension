import { describe, expect, it } from 'vitest'
import type { DesktopTool } from '../desktop/link'
import {
  desktopToolsForTask,
  MAX_DESCRIPTION,
  MAX_DESKTOP_TOOLS,
  namesTaskTool
} from './desktop-tools'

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
const names = (task: string) => desktopToolsForTask(CATALOG, task).map((t) => t.name)

describe('desktopToolsForTask', () => {
  it('offers web_use, not computer_use or open_url, for a web task', () => {
    // The real failure: a 2B model told to call web_use called computer_use instead.
    expect(names('Call the web_use tool with the goal: open https://example.com')).toEqual([
      'web_use'
    ])
  })

  it('offers computer_use when the task is about the computer', () => {
    expect(names('use computer use to open the Settings app on my desktop')).toContain(
      'computer_use'
    )
  })

  it('adds the tools whose words match the task, and only those', () => {
    expect(names('create a calendar event for lunch')).toEqual(['calendar_create_event'])
  })

  it('keeps web_use for when the user names it: the run is already in the browser', () => {
    // Reported: "go to x.com and search" went to the desktop's browser task instead of
    // navigating the tab the user was on.
    expect(names('go to x.com and search the web for open weight models')).not.toContain('web_use')
    expect(names('use web_use to search the web')).toContain('web_use')
  })

  it('keeps a tool the task names, even with no other overlap', () => {
    expect(names('please run mail_send')).toContain('mail_send')
  })

  it('caps the count and the description length', () => {
    const many = Array.from({ length: 20 }, (_, i) =>
      tool(`event_${i}`, `Event tool ${'x'.repeat(400)}`)
    )
    const out = desktopToolsForTask([tool('web_use'), ...many], 'web_use: add an event')
    expect(out).toHaveLength(MAX_DESKTOP_TOOLS)
    expect(out[0]?.name).toBe('web_use')
    expect(Math.max(...out.map((t) => t.description.length))).toBe(MAX_DESCRIPTION)
  })
})

describe('with a paired Pro desktop and a tab', () => {
  const withWebUse = (task: string) =>
    desktopToolsForTask(CATALOG, task, { webUse: true }).map((t) => t.name)

  it('offers web_use on every run, so the model can choose it for a web task', () => {
    expect(withWebUse('find the cheapest flight to Pune on skyscanner')).toContain('web_use')
  })

  it('still offers it beside the tools that fit, for the model to decide', () => {
    // A plain request is answered: web_use is offered, never called for the user.
    expect(withWebUse('Reply with exactly these three words: hello from OGAD')).toEqual([
      'web_use'
    ])
    expect(withWebUse('create a calendar event for lunch')).toEqual([
      'web_use',
      'calendar_create_event'
    ])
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
