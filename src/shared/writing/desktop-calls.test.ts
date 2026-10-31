// The worker's Scribe calls against a fake desktop bridge: the one boundary faked here. The
// real bridge request shaping (bridgeRequests) and the unavailable link run for real.
import { describe, expect, it, vi } from 'vitest'
import { bridgeRequests } from '../desktop/bridge-requests'
import { NO_SIGNALS } from './signals'
import { DesktopLinkError, DesktopRequestError } from '../desktop/link'
import { Unauthorized } from '../desktop/desktop-errors'
import { unavailableLink } from '../desktop/select'
import { cancelRewrite, readRewrite, startRewrite } from './stream-calls'
import {
  rewriteParams,
  dictionary,
  feedback,
  grammar,
  parseLearned,
  review,
  rewrite,
  teach,
  tone,
  writingFailure
} from './desktop-calls'

type Rpc = (method: string, params?: Record<string, unknown>) => Promise<unknown>

/** A desktop bridge that answers each op from a table, or throws its error code. */
function desktopAnswering(answers: Record<string, unknown>) {
  const calls: Array<{ method: string; params: Record<string, unknown> | undefined }> = []
  const rpc: Rpc = async (method, params) => {
    calls.push({ method, params })
    const op = (params?.request as { op: string }).op
    const answer = answers[op]
    if (answer instanceof Error) {
      throw answer
    }
    return answer
  }
  const link = bridgeRequests(rpc as never, async () => ({ code: '' }))
  return { link, calls }
}

describe('the writing RPC', () => {
  it('is one bridge method, writing, with the op and the /v1/writing/* body as request', async () => {
    const { link, calls } = desktopAnswering({ grammar: { issues: [] } })
    await grammar(link, 'Hello there.')
    expect(calls).toEqual([
      {
        method: 'writing',
        params: { request: { op: 'grammar', text: 'Hello there.', mode: 'live' } }
      }
    ])
  })

  it('reads grammar issues in the engine span form, dropping ones outside the text', async () => {
    const { link } = desktopAnswering({
      grammar: {
        issues: [
          {
            span: [0, 3],
            category: 'grammar',
            message: 'Agreement',
            replacements: ['She'],
            source: 'rules'
          },
          { span: [5, 99], category: 'grammar', message: 'Out of range', replacements: [] }
        ],
        grammarModel: { state: 'ready' }
      }
    })
    const res = await grammar(link, 'Her go home.')
    expect(res).toEqual({
      ok: true,
      issues: [
        expect.objectContaining({ start: 0, end: 3, category: 'grammar', replacements: ['She'] })
      ]
    })
  })

  it('says the grammar model is downloading so rules carry on', async () => {
    const { link } = desktopAnswering({
      grammar: { issues: [], grammarModel: { state: 'downloading', progress: 0.4 } }
    })
    expect(await grammar(link, 'Hi.')).toEqual({ ok: false, reason: 'grammar_downloading' })
  })

  it('asks for one version at a time, with the action for each way to rewrite', async () => {
    const { link, calls } = desktopAnswering({ rewrite: { options: ['A', ' ', 'B', 'C', 'D'] } })
    expect(await rewrite(link, { text: 'hey', mode: 'softer' })).toEqual({
      ok: true,
      options: ['A', 'B', 'C']
    })
    await rewrite(link, { text: 'hey', mode: 'shorter' })
    await rewrite(link, { text: 'hey', mode: 'clearer' })
    await rewrite(link, { text: 'hey', mode: 'persuasive' })
    await rewrite(link, { text: 'hey', mode: 'casual' })
    await rewrite(link, { text: 'hey', mode: 'formal' })
    await rewrite(link, { text: 'hey', mode: 'improve' })
    expect(calls.map((c) => c.params?.request)).toEqual([
      { op: 'rewrite', text: 'hey', options: 1, action: 'tone', tone: 'softer' },
      { op: 'rewrite', text: 'hey', options: 1, action: 'shorten' },
      { op: 'rewrite', text: 'hey', options: 1, action: 'simplify' },
      { op: 'rewrite', text: 'hey', options: 1, action: 'persuasive' },
      { op: 'rewrite', text: 'hey', options: 1, action: 'tone', tone: 'friendly' },
      { op: 'rewrite', text: 'hey', options: 1, action: 'tone', tone: 'formal' },
      { op: 'rewrite', text: 'hey', options: 1, action: 'improve' }
    ])
  })

  it('sends a paragraph with the text around it, and Markdown from a rich box as Markdown', async () => {
    const { link, calls } = desktopAnswering({ rewrite: { options: ['- *One*'] } })
    await rewrite(link, { text: '- *one*', mode: 'improve', context: 'Hi.\n[…]', markdown: true })
    expect(calls[0]?.params?.request).toEqual({
      op: 'rewrite',
      text: '- *one*',
      options: 1,
      action: 'improve',
      context: 'Hi.\n[…]',
      format: 'markdown'
    })
  })

  it('structures for the site: plain where Markdown would show as symbols, Markdown where it renders', () => {
    expect(rewriteParams({ text: 'a, b and c', mode: 'structure' }, 'mail.google.com')).toEqual({
      text: 'a, b and c',
      options: 1,
      action: 'structure',
      surface: 'mail.google.com',
      format: 'plain'
    })
    expect(rewriteParams({ text: 'x', mode: 'structure' }, 'www.notion.so').format).toBe('markdown')
    // A rich box writes Markdown back as formatted HTML, so it always asks for Markdown.
    expect(
      rewriteParams({ text: 'x', mode: 'structure', markdown: true }, 'mail.google.com').format
    ).toBe('markdown')
  })

  it('asks for another version unlike the ones shown', () => {
    expect(rewriteParams({ text: 'x', mode: 'improve', previous: ['A', 'B'] }).previous).toEqual([
      'A',
      'B'
    ])
  })

  it('names a rewrite with no model loaded, and an empty answer as a failure', async () => {
    expect(
      await rewrite(desktopAnswering({ rewrite: new DesktopRequestError('no-model') }).link, {
        text: 'x',
        mode: 'improve'
      })
    ).toEqual({ ok: false, reason: 'no_model' })
    expect(
      await rewrite(desktopAnswering({ rewrite: { options: [] } }).link, {
        text: 'x',
        mode: 'improve'
      })
    ).toEqual({
      ok: false,
      reason: 'failed'
    })
  })

  it('reads the tone, keeping only a known label', async () => {
    const harsh = {
      label: 'harsh',
      harsh: true,
      confidence: 0.9,
      signals: ['ALL CAPS'],
      source: 'llm'
    }
    const { link, calls } = desktopAnswering({ tone: { tone: harsh } })
    expect(await tone(link, 'STOP THIS NOW')).toEqual({ ok: true, tone: harsh })
    expect(calls[0]?.params?.request).toEqual({ op: 'tone', text: 'STOP THIS NOW', deep: true })
    expect(await tone(desktopAnswering({ tone: { tone: { label: 'angry' } } }).link, 'x')).toEqual({
      ok: true,
      tone: null
    })
  })

  it('reviews with a score kept within 0 to 100', async () => {
    const { link, calls } = desktopAnswering({ review: { issues: [], score: 82.6 } })
    expect(await review(link, 'Text.')).toEqual({
      ok: true,
      score: 83,
      issues: [],
      signals: NO_SIGNALS
    })
    expect(calls[0]?.params?.request).toEqual({
      op: 'review',
      text: 'Text.',
      mode: 'review',
      soWhat: true
    })
    expect(await review(desktopAnswering({ review: { score: 140 } }).link, 'T.')).toEqual({
      ok: true,
      score: null,
      issues: [],
      signals: NO_SIGNALS
    })
  })

  it('sends feedback as a FeedbackRequest and reads what Wrong taught', async () => {
    const { link, calls } = desktopAnswering({
      feedback: { learned: { kind: 'term', term: 'Wednesday' } }
    })
    const entry = {
      rule: 'spelling',
      category: 'spelling' as const,
      original: 'Wednesday',
      suggested: 'Wednesay',
      accepted: false
    }
    expect(await feedback(link, entry)).toEqual({ kind: 'term', term: 'Wednesday' })
    expect(calls[0]?.params?.request).toEqual({
      op: 'feedback',
      category: 'spelling',
      original: 'Wednesday',
      suggested: 'Wednesay',
      accepted: false,
      ruleId: 'spelling'
    })
    expect(
      await feedback(desktopAnswering({ feedback: new Error('internal') }).link, entry)
    ).toBeNull()
  })

  it('reads a muted rule, and nothing it cannot name', () => {
    expect(parseLearned({ learned: { kind: 'rule-muted', ruleId: 'passive' } })).toEqual({
      kind: 'rule-muted',
      ruleId: 'passive'
    })
    expect(parseLearned({ learned: null })).toBeNull()
    expect(parseLearned(null)).toBeNull()
  })

  it('lists the dictionary, and teaches or forgets a word with teach-term', async () => {
    const { link, calls } = desktopAnswering({
      dictionary: { words: ['Raahil', 7, 'x'.repeat(65)] }
    })
    expect(await dictionary(link)).toEqual(['Raahil'])
    const teachLink = desktopAnswering({ dictionary: { term: 'Raahil', known: false } })
    expect(await teach(teachLink.link, 'Raahil', false)).toBe(false)
    expect(teachLink.calls[0]?.params?.request).toEqual({
      op: 'dictionary',
      term: 'Raahil',
      remove: true
    })
    expect(calls[0]?.params?.request).toEqual({ op: 'dictionary' })
    expect(await dictionary(desktopAnswering({ dictionary: new Error('x') }).link)).toEqual([])
    expect(await teach(desktopAnswering({ dictionary: {} }).link, 'a', true)).toBeNull()
  })
})

describe('writingFailure', () => {
  it('names pro_required, an unpaired browser and the desktop not running', () => {
    expect(writingFailure(new DesktopRequestError('pro_required'))).toBe('pro_required')
    expect(writingFailure(new DesktopRequestError('not-pro'))).toBe('pro_required')
    expect(writingFailure(new DesktopRequestError('unpaired'))).toBe('not_paired')
    expect(writingFailure(new Unauthorized())).toBe('not_paired')
    expect(writingFailure(new DesktopLinkError('not_paired', 'x'))).toBe('not_paired')
    expect(writingFailure(new DesktopLinkError('invalid', 'x'))).toBe('failed')
    expect(writingFailure(new DesktopRequestError('internal'))).toBe('failed')
    expect(writingFailure(new Error('desktop_unavailable'))).toBe('offline')
    expect(writingFailure('nope')).toBe('failed')
  })

  it('reports the desktop as not running when no desktop answers', async () => {
    const away = unavailableLink('Test browser')
    expect(await grammar(away, 'Hi.')).toEqual({ ok: false, reason: 'offline' })
    expect(await rewrite(away, { text: 'Hi.', mode: 'improve' })).toEqual({
      ok: false,
      reason: 'offline'
    })
    expect(await tone(away, 'Hi.')).toEqual({ ok: false, reason: 'offline' })
    expect(await review(away, 'Hi.')).toEqual({ ok: false, reason: 'offline' })
  })

  it('reports pro_required from the desktop core on every call', async () => {
    const rpc = vi.fn(async () => {
      throw new DesktopRequestError('pro_required')
    })
    const link = bridgeRequests(rpc as never, async () => ({ code: '' }))
    expect(await grammar(link, 'Hi.')).toEqual({ ok: false, reason: 'pro_required' })
    expect(await rewrite(link, { text: 'Hi.', mode: 'formal' })).toEqual({
      ok: false,
      reason: 'pro_required'
    })
  })
})

describe('forModel', () => {
  it('sends the grammar model straight quotes, one character for one, so offsets hold', async () => {
    const { link, calls } = desktopAnswering({ grammar: { issues: [] }, review: { issues: [] } })
    const text = 'Tell me what’s next, “soon”, and we’ll go.'
    await grammar(link, text)
    await review(link, text)
    const sent = calls.map((c) => (c.params?.request as { text: string }).text)
    expect(sent).toEqual([
      `Tell me what's next, "soon", and we'll go.`,
      `Tell me what's next, "soon", and we'll go.`
    ])
    expect(sent[0]).toHaveLength(text.length)
  })
})

describe('the grammar model, while it is off', () => {
  it('shows nothing from it in the live check or the review', async () => {
    const issues = [
      {
        span: [0, 3],
        category: 'grammar',
        message: 'Model fix',
        replacements: ['X'],
        source: 'model'
      },
      {
        span: [4, 7],
        category: 'spelling',
        message: 'Spelling',
        replacements: ['the'],
        source: 'rules',
        ruleId: 'spelling'
      }
    ]
    const { link } = desktopAnswering({ grammar: { issues }, review: { issues, score: 70 } })
    const live = await grammar(link, 'Her teh home.')
    const full = await review(link, 'Her teh home.')
    expect(live.ok && live.issues.map((i) => i.rule)).toEqual(['spelling'])
    expect(full.ok && full.issues.map((i) => i.rule)).toEqual(['spelling'])
  })
})

describe('streamed rewrites', () => {
  it('starts one on the desktop and reads it from an offset', async () => {
    const { link, calls } = desktopAnswering({
      rewriteStart: { id: 'r1' },
      rewriteRead: { text: 'lo', length: 4, done: false },
      rewriteCancel: { cancelled: true }
    })
    expect(await startRewrite(link, { text: 'hey', mode: 'improve' }, 'github.com')).toEqual({
      ok: true,
      id: 'r1'
    })
    expect(await readRewrite(link, 'r1', 2)).toEqual({
      text: 'lo',
      length: 4,
      done: false,
      reset: false
    })
    await cancelRewrite(link, 'r1')
    expect(calls.map((c) => c.params?.request)).toEqual([
      { op: 'rewriteStart', text: 'hey', options: 1, action: 'improve', surface: 'github.com' },
      { op: 'rewriteRead', id: 'r1', from: 2 },
      { op: 'rewriteCancel', id: 'r1' }
    ])
  })

  it('falls back to the whole version on a desktop without streaming', async () => {
    const { link, calls } = desktopAnswering({
      rewriteStart: new DesktopRequestError('bad-request'),
      rewrite: { options: ['Whole'] }
    })
    expect(await startRewrite(link, { text: 'hey', mode: 'improve' })).toEqual({
      ok: true,
      whole: { ok: true, options: ['Whole'] }
    })
    expect(calls.map((c) => (c.params?.request as { op: string }).op)).toEqual([
      'rewriteStart',
      'rewrite'
    ])
  })

  it('names no model at the start, and a failure or reset in a read', async () => {
    expect(
      await startRewrite(
        desktopAnswering({ rewriteStart: new DesktopRequestError('no-model') }).link,
        {
          text: 'x',
          mode: 'improve'
        }
      )
    ).toEqual({ ok: false, reason: 'no_model' })
    const failed = desktopAnswering({
      rewriteRead: { text: '', length: 0, done: false, error: 'no-model' }
    })
    expect(await readRewrite(failed.link, 'r', 0)).toEqual({
      text: '',
      length: 0,
      done: true,
      reset: false,
      failure: 'no_model'
    })
    const reset = desktopAnswering({
      rewriteRead: { text: 'New', length: 3, done: false, reset: true }
    })
    expect((await readRewrite(reset.link, 'r', 9)).reset).toBe(true)
    const gone = desktopAnswering({ rewriteRead: new Error('desktop_unavailable') })
    expect((await readRewrite(gone.link, 'r', 0)).failure).toBe('offline')
  })
})

describe('the review signals', () => {
  it('asks for the "So what?" pass and returns the writing-standard signals', async () => {
    const { link, calls } = desktopAnswering({
      review: {
        issues: [],
        score: 60,
        signals: {
          youWe: { you: 1, we: 3, ratio: 0.33, target: 2, meetsTarget: false },
          wallOfText: [{ span: [0, 5], reason: 'long-paragraph', words: 95, suggest: 'structure' }]
        }
      }
    })
    const res = await review(link, 'We do it all.')
    expect(calls[0]?.params?.request).toEqual({
      op: 'review',
      text: 'We do it all.',
      mode: 'review',
      soWhat: true
    })
    expect(res.ok && res.signals).toEqual({
      youWe: { you: 1, we: 3, target: 2 },
      wallOfText: [{ start: 0, end: 5, reason: 'long-paragraph', words: 95 }],
      soWhat: []
    })
  })
})

describe("a read's warming flag", () => {
  it('passes the desktop warming flag on, and only when it is true', async () => {
    const { chunkOf } = await import('./stream-calls')
    expect(chunkOf({ text: '', length: 0, restarts: 0, warming: true, done: false }, 0)).toEqual({
      text: '',
      length: 0,
      done: false,
      reset: false,
      restarts: 0,
      warming: true
    })
    expect(chunkOf({ text: 'a', length: 1, restarts: 0, done: false }, 0).warming).toBeUndefined()
  })
})

describe('warming the chat model', () => {
  it("asks the desktop's warm op, and its status on a desktop without one", async () => {
    const { warmModel } = await import('./stream-calls')
    const fresh = desktopAnswering({ warm: { rewriteModel: { loaded: false, warming: true } } })
    expect(await warmModel(fresh.link, false)).toBe(true)
    expect(fresh.calls.map((c) => (c.params?.request as { op: string }).op)).toEqual(['warm'])

    const older = desktopAnswering({
      warm: new DesktopRequestError('bad-request'),
      status: { warming: false }
    })
    expect(await warmModel(older.link, false)).toBe(false)
    expect(older.calls.map((c) => (c.params?.request as { op: string }).op)).toEqual([
      'warm',
      'status'
    ])

    const polling = desktopAnswering({ status: { rewriteModel: { warming: true } } })
    expect(await warmModel(polling.link, true)).toBe(true)
    expect(polling.calls.map((c) => (c.params?.request as { op: string }).op)).toEqual(['status'])
  })
})
