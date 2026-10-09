import { describe, expect, it } from 'vitest'
import { stepSummary } from './step-summary'

const desktop = { tool: 'desktop', name: 'get_weather', args: {} } as const

describe('stepSummary', () => {
  it('never echoes page-derived output', () => {
    expect(stepSummary({ tool: 'read_page' }, { ok: true, output: 'secret page text' })).toBe(
      'Read the page.'
    )
    expect(stepSummary(desktop, { ok: true, output: 'from the page', untrusted: true })).toBe(
      'Result is ready.'
    )
    expect(stepSummary({ tool: 'click', id: 2 }, { ok: false, output: 'Error: gone' })).toBe(
      'This step failed.'
    )
  })

  it('shows the first line of a desktop result, local paths masked', () => {
    expect(stepSummary(desktop, { ok: true, output: 'Sunny, 21C\nmore' })).toBe('Sunny, 21C')
    expect(stepSummary(desktop, { ok: true, output: 'Saved /home/me/notes.md' })).toBe(
      'Saved [local file]'
    )
    expect(stepSummary(desktop, { ok: false, output: 'Error: offline' })).toBe('offline')
    expect(stepSummary(desktop, { ok: true, output: '{"a":1}' })).toBe('Result is ready.')
    expect(stepSummary(desktop, { ok: true, output: 'x'.repeat(200) })).toHaveLength(140)
  })

  it('uses the desktop wording for the browser steps', () => {
    expect(stepSummary({ tool: 'search_chats', query: 'q' }, { ok: true, output: '' })).toBe(
      'Found matching items.'
    )
    expect(stepSummary({ tool: 'scroll', direction: 'down' }, { ok: true, output: '' })).toBe(
      'Step finished.'
    )
  })
})
