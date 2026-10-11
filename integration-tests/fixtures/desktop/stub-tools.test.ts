import { describe, expect, it } from 'vitest'
import type { DesktopTool } from '../../../src/shared/desktop/link'
import { CONNECTOR_TOOLS, DEMO_CONNECTOR, NATIVE_TOOLS } from './stub-tools-catalog'
import { DEMO_PREFIX, STUB_TOOLS, runStubTool, validateToolArgs } from './stub-tools'

const NOW = Date.UTC(2026, 9, 4, 12)
const run = (name: string, args: unknown) => runStubTool(STUB_TOOLS, { name, args }, NOW)

/** OGAD's macOS native tool names, in its NATIVE_TOOL_SPECS order. */
const OGAD_NATIVE = [
  'get_current_location',
  'calendar_create_event',
  'calendar_list_events',
  'reminders_create',
  'reminders_list',
  'contacts_search',
  'messages_send',
  'mail_send',
  'open_url',
  'web_use',
  'computer_use'
]

const VALID_ARGS: Record<string, Record<string, unknown>> = {
  get_current_location: {},
  calendar_create_event: { title: 'Dentist', start: '2026-10-05T09:00:00' },
  calendar_list_events: { start: '2026-10-05T00:00:00Z', end: '2026-10-06T00:00:00Z' },
  reminders_create: { title: 'Call Sam' },
  reminders_list: {},
  contacts_search: { query: 'sam' },
  messages_send: { to: '+1 555 0100', text: 'hi' },
  mail_send: { to: 'sam@offgrid.test' },
  open_url: { url: 'https://example.test/page' },
  web_use: { goal: 'find a recipe', url: 'https://example.test' },
  computer_use: { goal: 'share the deck', sessionLimitMinutes: 5 },
  notion_search: { query: 'roadmap' }
}

describe('catalog', () => {
  it('mirrors OGAD native tools by name, plus one demo connector', () => {
    expect(NATIVE_TOOLS.map((t) => t.name)).toEqual(OGAD_NATIVE)
    expect(NATIVE_TOOLS.every((t) => t.source === 'native' && t.connector === undefined)).toBe(true)
    expect(CONNECTOR_TOOLS).toEqual([
      expect.objectContaining({
        name: 'notion_search',
        source: 'connector',
        connector: DEMO_CONNECTOR
      })
    ])
    expect(STUB_TOOLS).toHaveLength(OGAD_NATIVE.length + 1)
  })

  it('every schema is an object whose required keys are declared properties', () => {
    for (const t of STUB_TOOLS) {
      const p = t.parameters as { type: string; properties: object; required?: string[] }
      expect(p.type).toBe('object')
      for (const r of p.required ?? []) {
        expect(Object.keys(p.properties)).toContain(r)
      }
      expect(t.description.length).toBeGreaterThan(20)
    }
  })

  it('every catalog tool has a runner that accepts valid arguments', () => {
    expect(Object.keys(VALID_ARGS).sort()).toEqual(STUB_TOOLS.map((t) => t.name).sort())
    for (const t of STUB_TOOLS) {
      const res = run(t.name, VALID_ARGS[t.name])
      expect(res.ok, t.name).toBe(true)
      expect(res.output.startsWith(`${DEMO_PREFIX} `)).toBe(true)
    }
  })
})

describe('validateToolArgs', () => {
  const tool: DesktopTool = {
    name: 't',
    description: 'test tool',
    source: 'native',
    parameters: {
      type: 'object',
      properties: {
        s: { type: 'string' },
        b: { type: 'boolean' },
        n: { type: 'number' },
        i: { type: 'integer' },
        free: {}
      },
      required: ['s']
    }
  }

  it('rejects non-objects', () => {
    for (const a of [null, [], 'x', 3]) {
      expect(validateToolArgs(tool, a)).toBe('Arguments must be a JSON object.')
    }
  })

  it('rejects missing, null and empty required values', () => {
    for (const a of [{}, { s: null }, { s: '' }]) {
      expect(validateToolArgs(tool, a)).toBe('Missing required argument: s.')
    }
  })

  it('checks declared types and ignores undeclared keys', () => {
    expect(validateToolArgs(tool, { s: 1 })).toBe('Argument s must be a string.')
    expect(validateToolArgs(tool, { s: 'x', b: 'yes' })).toBe('Argument b must be a boolean.')
    expect(validateToolArgs(tool, { s: 'x', n: Number.NaN })).toBe('Argument n must be a number.')
    expect(validateToolArgs(tool, { s: 'x', i: 1.5 })).toBe('Argument i must be a integer.')
    expect(validateToolArgs(tool, { s: 'x', b: true, n: 2.5, i: 3, free: [1], extra: 1 })).toBe(
      null
    )
  })

  it('tolerates a schema with no properties or required list', () => {
    expect(validateToolArgs({ ...tool, parameters: {} }, { anything: 1 })).toBe(null)
  })
})

describe('runStubTool', () => {
  it('refuses unknown tools, including prototype keys and catalog entries with no runner', () => {
    expect(run('rm_rf', {})).toEqual({ ok: false, output: `${DEMO_PREFIX} Unknown tool: rm_rf.` })
    expect(run('toString', {}).ok).toBe(false)
    const orphan: DesktopTool = {
      name: 'orphan',
      description: 'd',
      parameters: {},
      source: 'native'
    }
    expect(runStubTool([orphan], { name: 'orphan', args: {} }, NOW).ok).toBe(false)
  })

  it('reports invalid arguments', () => {
    expect(run('messages_send', { to: 'x' })).toEqual({
      ok: false,
      output: `${DEMO_PREFIX} Missing required argument: text.`
    })
  })

  it('never claims a send, a task or a write actually happened', () => {
    for (const name of [
      'messages_send',
      'mail_send',
      'web_use',
      'computer_use',
      'open_url',
      'calendar_create_event',
      'reminders_create'
    ]) {
      const out = run(name, VALID_ARGS[name]).output
      expect(out, name).toContain('Would ')
      expect(out, name).not.toMatch(/\b(Sent|Created|Opened)\b/)
    }
  })

  it('returns a fake location stamped with the clock', () => {
    const out = JSON.parse(run('get_current_location', {}).output.slice(DEMO_PREFIX.length))
    expect(out).toMatchObject({ latitude: 0, longitude: 0, timestamp: new Date(NOW).toISOString() })
  })

  it('lists demo events inside the range only', () => {
    const day = JSON.parse(
      run('calendar_list_events', VALID_ARGS.calendar_list_events).output.slice(DEMO_PREFIX.length)
    )
    expect(day).toHaveLength(2)
    const short = run('calendar_list_events', {
      start: '2026-10-05T00:00:00Z',
      end: '2026-10-05T02:00:00Z'
    })
    expect(JSON.parse(short.output.slice(DEMO_PREFIX.length))).toEqual([
      {
        title: 'Standup (demo)',
        start: '2026-10-05T01:00:00.000Z',
        end: '2026-10-05T01:30:00.000Z'
      }
    ])
  })

  it('rejects bad calendar times', () => {
    expect(run('calendar_list_events', { start: 'soon', end: '2026-10-05' }).ok).toBe(false)
    expect(run('calendar_list_events', { start: '2026-10-06', end: '2026-10-05' }).ok).toBe(false)
    expect(run('calendar_create_event', { title: 'x', start: 'tomorrow' }).ok).toBe(false)
    expect(run('calendar_create_event', { title: 'x', start: '2026-10-05', end: 'later' }).ok).toBe(
      false
    )
    expect(
      run('calendar_create_event', { title: 'x', start: '2026-10-05', end: '2026-10-05T01:00' }).ok
    ).toBe(true)
  })

  it('rejects a relative URL for open_url', () => {
    expect(run('open_url', { url: '/relative' }).ok).toBe(false)
  })

  it('searches demo contacts by name', () => {
    const out = JSON.parse(
      run('contacts_search', { query: 'EXAMPLE' }).output.slice(DEMO_PREFIX.length)
    )
    expect(out).toEqual([expect.objectContaining({ name: 'Alex Example' })])
    expect(run('contacts_search', { query: 'nobody' }).output).toBe(`${DEMO_PREFIX} []`)
  })
})
