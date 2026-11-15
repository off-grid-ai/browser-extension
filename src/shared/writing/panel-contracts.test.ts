import { describe, expect, it } from 'vitest'
import { envelope } from '../messaging/contracts'
import {
  isPartChange,
  parseFieldChange,
  parseScribeApply,
  parseWritingPanelRequest
} from './panel-contracts'

const parse = (payload: unknown) => parseWritingPanelRequest(envelope(payload))

describe('parseWritingPanelRequest', () => {
  it('takes a review and a rewrite of the text', () => {
    expect(parse({ type: 'writing.review', text: 'Hi.' })).toEqual({
      type: 'writing.review',
      text: 'Hi.'
    })
    expect(parse({ type: 'writing.rewrite', text: 'Hi', action: 'tone', tone: 'formal' })).toEqual({
      type: 'writing.rewrite',
      text: 'Hi',
      action: 'tone',
      tone: 'formal'
    })
    expect(parse({ type: 'writing.rewrite', text: 'Hi', action: 'loud' })).toBeNull()
  })

  it('sends a fix to one frame, checked against what the span held', () => {
    const change = { kind: 'span', start: 4, end: 7, expect: 'teh', text: 'the' }
    expect(parse({ type: 'writing.apply', target: { tabId: 3, frameId: 0 }, change })).toEqual({
      type: 'writing.apply',
      target: { tabId: 3, frameId: 0 },
      change
    })
    expect(parse({ type: 'writing.apply', target: { tabId: -1, frameId: 0 }, change })).toBeNull()
  })

  it('takes feedback as the page card does', () => {
    const entry = {
      rule: 'r',
      category: 'grammar',
      original: 'a',
      suggested: 'b',
      accepted: false
    }
    expect(parse({ type: 'writing.feedback', entry })).toEqual({ type: 'writing.feedback', entry })
    expect(parse({ type: 'writing.feedback', entry: { ...entry, rule: 5 } })).toBeNull()
    expect(parse({ type: 'writing.feedback' })).toBeNull()
  })

  it("never reaches Object's prototype for a type like constructor", () => {
    expect(parse({ type: 'constructor' })).toBeNull()
    expect(parse({ type: 'toString' })).toBeNull()
    expect(parseWritingPanelRequest({ payload: { type: 'writing.review', text: 'x' } })).toBeNull()
  })
})

describe('parseFieldChange', () => {
  it('takes a span or the whole text, and refuses a backwards span', () => {
    expect(parseFieldChange({ kind: 'all', expect: 'a', text: 'b' })).toEqual({
      kind: 'all',
      expect: 'a',
      text: 'b'
    })
    expect(parseFieldChange({ kind: 'span', start: 5, end: 2, expect: '', text: '' })).toBeNull()
    expect(parseFieldChange({ kind: 'span', start: 0, end: 1, text: 'x' })).toBeNull()
    expect(parseFieldChange(null)).toBeNull()
  })
})

describe('parseScribeApply', () => {
  it("reads the worker's fix for the page", () => {
    const change = { kind: 'all', expect: 'a', text: 'b' }
    expect(parseScribeApply(envelope({ type: 'scribe.apply', change }))).toEqual({
      type: 'scribe.apply',
      change
    })
    expect(parseScribeApply(envelope({ type: 'scribe.apply', change: {} }))).toBeNull()
    expect(parseScribeApply(envelope({ type: 'other' }))).toBeNull()
    expect(parseScribeApply('x')).toBeNull()
  })
})

describe('a formatted change', () => {
  it("carries the whole box's rewrite as Markdown, never flattened", () => {
    expect(parseFieldChange({ kind: 'formatted', expect: 'a', markdown: '- *b*' })).toEqual({
      kind: 'formatted',
      expect: 'a',
      markdown: '- *b*'
    })
    expect(parseFieldChange({ kind: 'formatted', expect: 'a', markdown: '' })).toBeNull()
    expect(parseFieldChange({ kind: 'formatted', expect: 'a' })).toBeNull()
  })
})

describe("the panel's streamed rewrite", () => {
  it('starts, reads and cancels like the page', () => {
    expect(parse({ type: 'writing.rewriteStart', text: 'a', action: 'improve' })).toEqual({
      type: 'writing.rewriteStart',
      text: 'a',
      action: 'improve'
    })
    expect(parse({ type: 'writing.rewriteRead', id: 'r', from: 3 })).toEqual({
      type: 'writing.rewriteRead',
      id: 'r',
      from: 3
    })
    expect(parse({ type: 'writing.rewriteCancel', id: 'r' })).toEqual({
      type: 'writing.rewriteCancel',
      id: 'r'
    })
    expect(parse({ type: 'writing.rewriteRead', id: 7 })).toBeNull()
  })
})

describe('a formatted passage', () => {
  it('carries its span, so only that passage goes back formatted', () => {
    expect(
      parseFieldChange({ kind: 'formatted', expect: 'a', markdown: '- a', start: 4, end: 9 })
    ).toEqual({
      kind: 'formatted',
      expect: 'a',
      markdown: '- a',
      start: 4,
      end: 9
    })
    expect(
      parseFieldChange({ kind: 'formatted', expect: 'a', markdown: '- a', start: 9, end: 4 })
    ).toEqual({
      kind: 'formatted',
      expect: 'a',
      markdown: '- a'
    })
  })
})

describe('isPartChange', () => {
  it('is true for a span or a formatted passage, false for the whole box', () => {
    expect(isPartChange({ kind: 'span', start: 0, end: 1, expect: 'a', text: 'b' })).toBe(true)
    expect(isPartChange({ kind: 'formatted', expect: 'a', markdown: 'b', start: 0, end: 1 })).toBe(
      true
    )
    expect(isPartChange({ kind: 'formatted', expect: 'a', markdown: 'b' })).toBe(false)
    expect(isPartChange({ kind: 'all', expect: 'a', text: 'b' })).toBe(false)
  })
})
