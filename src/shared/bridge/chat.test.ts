import { describe, expect, it } from 'vitest'
import {
  MAX_BRANCH_FROM,
  MAX_PAGE_TEXT_CHARS,
  MAX_HISTORY_TURNS,
  MAX_PROMPT_CHARS,
  MAX_TURN_CHARS,
  parseChatStart,
  parseChatRead
} from './chat'
const input = { runId: 'run00001', conversationId: 'chat0001', mode: 'chat', prompt: 'hello' }
describe('Desktop ChatStart parser parity', () => {
  it.each([0, 1, MAX_BRANCH_FROM, undefined])('accepts branchFrom %s', (branchFrom) => {
    expect(parseChatStart({ ...input, branchFrom })?.branchFrom).toBe(branchFrom)
  })
  it.each([-1, MAX_BRANCH_FROM + 1, 0.5, NaN, Infinity, '1', null])(
    'rejects branchFrom %s',
    (branchFrom) => {
      expect(parseChatStart({ ...input, branchFrom })).toBeNull()
    }
  )
  it('accepts the old branch form and returns only contract fields', () => {
    expect(parseChatStart({ ...input, branch: true, history: [], extra: true })).toEqual({
      ...input,
      branch: true,
      branchFrom: undefined,
      history: [],
      page: undefined,
      imageDataUrl: undefined,
      tabId: undefined
    })
  })
  it('enforces prompt and history boundaries', () => {
    expect(parseChatStart({ ...input, prompt: 'x'.repeat(MAX_PROMPT_CHARS) })).not.toBeNull()
    expect(parseChatStart({ ...input, prompt: 'x'.repeat(MAX_PROMPT_CHARS + 1) })).toBeNull()
    const history = Array.from({ length: MAX_HISTORY_TURNS }, () => ({
      role: 'assistant',
      content: 'x'.repeat(MAX_TURN_CHARS)
    }))
    // The independent HTTP body cap also applies.
    expect(
      parseChatStart({ ...input, history: history.map((t) => ({ ...t, content: '' })) })
    ).not.toBeNull()
    expect(parseChatStart({ ...input, history: [...history, history[0]] })).toBeNull()
    expect(parseChatStart({ ...input, history: [history[0]] })).not.toBeNull()
    expect(
      parseChatStart({
        ...input,
        history: [{ role: 'user', content: 'x'.repeat(MAX_TURN_CHARS + 1) }]
      })
    ).toBeNull()
    expect(
      parseChatRead({
        ...input,
        cursor: 0,
        done: true,
        events: [],
        history: [{ role: 'assistant', content: '' }]
      })
    ).not.toBeNull()
  })
  it.each([
    null,
    [],
    { ...input, runId: 'bad' },
    { ...input, prompt: ' ' },
    { ...input, mode: 'bad' },
    { ...input, history: [{ role: 'system', content: '' }] },
    { ...input, imageDataUrl: 'data:image/svg+xml;base64,AA==' },
    { ...input, tabId: -1 },
    {
      ...input,
      page: { title: '', url: 'https://example.com', text: 'x'.repeat(MAX_PAGE_TEXT_CHARS + 1) }
    },
    { ...input, extra: 'x'.repeat(2800001) }
  ])('rejects invalid input', (value) => {
    expect(parseChatStart(value)).toBeNull()
  })
})

it('accepts the Desktop page contract and rejects invalid identity or extra fields', () => {
  const page = {
    title: 'x'.repeat(500),
    url: 'https://example.com',
    text: 'x'.repeat(MAX_PAGE_TEXT_CHARS)
  }
  expect(parseChatStart({ ...input, page })?.page).toEqual(page)
  for (const invalid of [
    { ...page, title: 'x'.repeat(501) },
    { ...page, url: 'https://example.com/' + 'x'.repeat(2000) },
    { ...page, url: 'file:///tmp/page' },
    { ...page, url: 'invalid' },
    { ...page, extra: true },
    { title: '', url: page.url },
    Object.assign(Object.create({ inherited: true }), page)
  ]) {
    expect(parseChatStart({ ...input, page: invalid })).toBeNull()
  }
})
