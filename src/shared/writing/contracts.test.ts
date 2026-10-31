import { describe, expect, it } from 'vitest'
import { envelope } from '../messaging/contracts'
import { MAX_WRITING_CHARS, parseScribeRequest } from './contracts'

const parse = (payload: unknown) => parseScribeRequest(envelope(payload))

describe('parseScribeRequest', () => {
  it('turns Scribe off or on for a site only with the click that asked', () => {
    expect(parse({ type: 'scribe.siteOff', isTrusted: true })).toEqual({
      type: 'scribe.siteOff',
      isTrusted: true
    })
    expect(parse({ type: 'scribe.siteOn', isTrusted: false })).toEqual({
      type: 'scribe.siteOn',
      isTrusted: false
    })
    expect(parse({ type: 'scribe.siteOff' })).toBeNull()
    expect(parse({ type: 'scribe.openDesktop', isTrusted: 'yes' })).toBeNull()
  })

  it('never takes the site from the page', () => {
    expect(parse({ type: 'scribe.siteOff', isTrusted: true, site: 'evil.example' })).toEqual({
      type: 'scribe.siteOff',
      isTrusted: true
    })
  })

  it('carries text for checks and rewrites, within the cap', () => {
    expect(parse({ type: 'scribe.check', text: 'Hi' })).toEqual({
      type: 'scribe.check',
      text: 'Hi'
    })
    expect(parse({ type: 'scribe.grammar', text: 'Hi.' })).toEqual({
      type: 'scribe.grammar',
      text: 'Hi.'
    })
    expect(parse({ type: 'scribe.tone', text: 'Hi' })).toEqual({ type: 'scribe.tone', text: 'Hi' })
    expect(parse({ type: 'scribe.rewrite', text: 'Hi', mode: 'softer' })).toEqual({
      type: 'scribe.rewrite',
      text: 'Hi',
      mode: 'softer'
    })
    expect(parse({ type: 'scribe.rewrite', text: 'Hi', mode: 'evil' })).toBeNull()
    expect(parse({ type: 'scribe.check', text: '' })).toBeNull()
    expect(parse({ type: 'scribe.check', text: 'x'.repeat(MAX_WRITING_CHARS + 1) })).toBeNull()
    expect(parse({ type: 'scribe.review', text: 'Hi', isTrusted: true })).toEqual({
      type: 'scribe.review',
      text: 'Hi',
      isTrusted: true
    })
    expect(parse({ type: 'scribe.review', text: 'Hi' })).toBeNull()
  })

  it('takes feedback with the flagged span and fix only, never a paragraph', () => {
    const ok = {
      type: 'scribe.feedback',
      rule: 'spelling',
      category: 'spelling',
      original: 'teh',
      suggested: 'the',
      accepted: true
    }
    expect(parse(ok)).toEqual(ok)
    expect(parse({ ...ok, original: 'x'.repeat(201) })).toBeNull()
    expect(parse({ ...ok, category: 'gossip' })).toBeNull()
    expect(parse({ ...ok, accepted: 'yes' })).toBeNull()
  })

  it('teaches one word at a time', () => {
    expect(parse({ type: 'scribe.teach', word: 'Raahil', known: true })).toEqual({
      type: 'scribe.teach',
      word: 'Raahil',
      known: true
    })
    expect(parse({ type: 'scribe.teach', word: '', known: true })).toBeNull()
    expect(parse({ type: 'scribe.teach', word: 'a', known: 1 })).toBeNull()
  })

  it('answers bare state and load requests, and refuses anything else', () => {
    expect(parse({ type: 'scribe.state' })).toEqual({ type: 'scribe.state' })
    expect(parse({ type: 'scribe.load', extra: 1 })).toEqual({ type: 'scribe.load' })
    expect(parse({ type: 'inline.fill' })).toBeNull()
    expect(parseScribeRequest({ source: 'page', payload: { type: 'scribe.state' } })).toBeNull()
    expect(parseScribeRequest(null)).toBeNull()
  })
})

describe('Review all from a rich box', () => {
  it('sends the field as Markdown beside its text', () => {
    expect(parse({ type: 'scribe.review', text: 'a', markdown: '- *a*', isTrusted: true })).toEqual(
      {
        type: 'scribe.review',
        text: 'a',
        markdown: '- *a*',
        isTrusted: true
      }
    )
    expect(
      parse({
        type: 'scribe.rewrite',
        text: '- *a*',
        mode: 'improve',
        markdown: true,
        context: 'x'
      })
    ).toEqual({
      type: 'scribe.rewrite',
      text: '- *a*',
      mode: 'improve',
      context: 'x',
      markdown: true
    })
    expect(parse({ type: 'scribe.loadModel', isTrusted: true })).toEqual({
      type: 'scribe.loadModel',
      isTrusted: true
    })
    expect(parse({ type: 'scribe.modelToLoad' })).toEqual({ type: 'scribe.modelToLoad' })
  })
})

describe('streamed rewrite requests', () => {
  it('start like a rewrite, read by id and offset, and cancel by id', () => {
    expect(
      parse({ type: 'scribe.rewriteStart', text: 'a', mode: 'structure', previous: ['b', 3] })
    ).toEqual({
      type: 'scribe.rewriteStart',
      text: 'a',
      mode: 'structure',
      previous: ['b']
    })
    expect(parse({ type: 'scribe.rewriteRead', id: 'r-1', from: 12 })).toEqual({
      type: 'scribe.rewriteRead',
      id: 'r-1',
      from: 12
    })
    expect(parse({ type: 'scribe.rewriteRead', id: 'r-1' })).toEqual({
      type: 'scribe.rewriteRead',
      id: 'r-1',
      from: 0
    })
    expect(parse({ type: 'scribe.rewriteCancel', id: 'r-1' })).toEqual({
      type: 'scribe.rewriteCancel',
      id: 'r-1'
    })
    expect(parse({ type: 'scribe.rewriteRead', id: '../x', from: 1 })).toBeNull()
    expect(parse({ type: 'scribe.rewriteRead', id: 'r', from: -1 })).toBeNull()
    expect(parse({ type: 'scribe.rewriteStart', text: 'a', mode: 'simplify' })).toBeNull()
  })
})

describe('warming request', () => {
  it('starts the model, or only polls', () => {
    expect(parse({ type: 'scribe.warm' })).toEqual({ type: 'scribe.warm', poll: false })
    expect(parse({ type: 'scribe.warm', poll: true })).toEqual({ type: 'scribe.warm', poll: true })
  })
})
