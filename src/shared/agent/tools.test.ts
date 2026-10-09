import { describe, expect, it } from 'vitest'
import {
  AGENT_TOOLS,
  parseToolCall,
  stepLabel,
  toolsForRequest,
  type AgentAction,
  actionMayNavigate,
  isOwnPage
} from './tools'

describe('toolsForRequest', () => {
  it('emits OpenAI function tools for every agent tool', () => {
    const tools = toolsForRequest() as Array<{ type: string; function: { name: string } }>
    expect(tools.map((t) => t.function.name)).toEqual(AGENT_TOOLS.map((t) => t.name))
    expect(tools.every((t) => t.type === 'function')).toBe(true)
  })
})

describe('parseToolCall', () => {
  it.each([
    ['read_page', '{}', { tool: 'read_page' }],
    ['read_page', '', { tool: 'read_page' }],
    ['go_back', undefined, { tool: 'go_back' }],
    ['click', '{"id":3}', { tool: 'click', id: 3 }],
    ['click', '{"id":"7"}', { tool: 'click', id: 7 }],
    ['type', '{"id":2,"text":"hi"}', { tool: 'type', id: 2, text: 'hi', submit: false }],
    ['type', { id: 2, text: 'q', submit: true }, { tool: 'type', id: 2, text: 'q', submit: true }],
    ['select', '{"id":4,"value":"Blue"}', { tool: 'select', id: 4, value: 'Blue' }],
    ['scroll', '{"direction":"down"}', { tool: 'scroll', direction: 'down' }],
    [
      'navigate',
      '{"url":"https://example.com/a"}',
      { tool: 'navigate', url: 'https://example.com/a' }
    ],
    ['navigate', '{"url":"example.com"}', { tool: 'navigate', url: 'https://example.com/' }],
    ['search_chats', '{"query":"lisbon"}', { tool: 'search_chats', query: 'lisbon' }]
  ] as const)('%s %j', (name, args, action) => {
    expect(parseToolCall(name, args)).toEqual({ ok: true, action })
  })

  it.each([
    ['exfiltrate', '{}', /Unknown tool/],
    ['toString', '{}', /Unknown tool/],
    [3, '{}', /Unknown tool/],
    ['click', '{bad', /not valid JSON/],
    ['click', '[1]', /must be an object/],
    ['click', '{"id":-1}', /numeric id/],
    ['click', '{"id":1.5}', /numeric id/],
    ['click', '{"id":99999}', /numeric id/],
    ['type', '{"id":1}', /text string/],
    ['select', '{"id":1}', /value string/],
    ['scroll', '{"direction":"left"}', /up" or "down/],
    ['navigate', '{"url":"javascript:alert(1)"}', /http\(s\) URL/],
    ['navigate', '{"url":"file:///etc/passwd"}', /http\(s\) URL/],
    ['navigate', '{"url":"chrome://settings"}', /http\(s\) URL/],
    ['navigate', '{"url":"http://"}', /http\(s\) URL/],
    ['navigate', '{"url":3}', /http\(s\) URL/],
    ['search_chats', '{"query":"  "}', /needs a query/]
  ])('refuses %s %s', (name, args, reason) => {
    const result = parseToolCall(name, args)
    expect(result.ok).toBe(false)
    expect(!result.ok && result.reason).toMatch(reason)
  })

  it('caps typed text', () => {
    const result = parseToolCall('type', { id: 1, text: 'x'.repeat(9000) })
    expect(result.ok && result.action.tool === 'type' && result.action.text.length).toBe(5000)
  })
})

describe('stepLabel', () => {
  const cases: Array<[AgentAction, string | undefined, string]> = [
    [{ tool: 'read_page' }, undefined, 'Reading the page'],
    [{ tool: 'click', id: 3 }, 'Sign in', 'Clicking "Sign in"'],
    [{ tool: 'click', id: 3 }, undefined, 'Clicking element 3'],
    [{ tool: 'type', id: 2, text: 'x', submit: false }, 'Search', 'Typing into "Search"'],
    [{ tool: 'type', id: 2, text: 'x', submit: false }, undefined, 'Typing into element 2'],
    [{ tool: 'select', id: 1, value: 'Blue' }, undefined, 'Choosing "Blue"'],
    [{ tool: 'scroll', direction: 'up' }, undefined, 'Scrolling up'],
    [{ tool: 'navigate', url: 'https://example.com/x' }, undefined, 'Opening example.com'],
    [{ tool: 'go_back' }, undefined, 'Going back'],
    [{ tool: 'search_chats', query: 'trip' }, undefined, 'Searching previous chats for "trip"']
  ]
  it.each(cases)('%j', (action, label, expected) => {
    expect(stepLabel(action, label)).toBe(expected)
  })

  it('falls back for an unexpected action', () => {
    expect(stepLabel({ tool: 'mystery' } as unknown as AgentAction)).toBe('Working')
  })
})

describe('actionMayNavigate', () => {
  it('waits after clicks, typing and selects, not after reading or scrolling', () => {
    expect(actionMayNavigate({ tool: 'click', id: 1 })).toBe(true)
    expect(actionMayNavigate({ tool: 'type', id: 1, text: 'x', submit: true })).toBe(true)
    expect(actionMayNavigate({ tool: 'select', id: 1, value: 'a' })).toBe(true)
    expect(actionMayNavigate({ tool: 'read_page' })).toBe(false)
    expect(actionMayNavigate({ tool: 'scroll', direction: 'down' })).toBe(false)
  })
})

describe('isOwnPage', () => {
  const base = 'chrome-extension://abc/'
  it("is the extension's own page, which a run never drives", () => {
    expect(isOwnPage('chrome-extension://abc/src/sidepanel/index.html', base)).toBe(true)
  })
  it('is not a web page, a new tab, or a tab whose address is hidden', () => {
    expect(isOwnPage('https://x.com/', base)).toBe(false)
    expect(isOwnPage('chrome://newtab/', base)).toBe(false)
    expect(isOwnPage('chrome-extension://other/page.html', base)).toBe(false)
    expect(isOwnPage(undefined, base)).toBe(false)
    expect(isOwnPage('https://x.com/', '')).toBe(false)
  })
})
