import { describe, expect, it } from 'vitest'
import type { GatewayResult } from '../gateway/call'
import {
  EMPTY_REPLY_NUDGE,
  FINAL_ANSWER_PROMPT,
  NO_ANSWER,
  OUT_OF_STEPS,
  PAGE_ELIDED,
  STALE_BATCH,
  STUCK_PROMPT,
  type AgentMessage,
  type Completion
} from './loop'
import { REPEAT_REFUSED } from './repeat-guard'
import { runAgent, unreadableTab, type AgentDeps, type StepEvent, type ToolOutcome } from './run'
import type { AgentAction } from './tools'

// A scripted model: each call returns the next completion. The loop under test is the real
// one; only the model and the tab are fakes, because they are the true boundaries.
function harness(
  script: Array<GatewayResult<Completion>>,
  tool: (a: AgentAction) => Promise<ToolOutcome> = async () => ({ ok: true, output: 'ok' })
) {
  const seen: AgentMessage[][] = []
  const steps: StepEvent[] = []
  const actions: AgentAction[] = []
  let abort = false
  let clock = 0
  const deps: AgentDeps = {
    complete: async (messages) => {
      seen.push([...messages])
      return script.shift() ?? { ok: true, value: { content: 'fallback', toolCalls: [] } }
    },
    run: async (a) => {
      actions.push(a)
      return tool(a)
    },
    step: (e) => steps.push(e),
    aborted: () => abort,
    // Every reading is 5 ms after the last, so each step takes exactly 5 ms.
    now: () => (clock += 5)
  }
  return { deps, seen, steps, actions, stop: () => (abort = true) }
}

const say = (content: string): GatewayResult<Completion> => ({
  ok: true,
  value: { content, toolCalls: [] }
})
const call = (name: string, args: unknown, id = 'c'): GatewayResult<Completion> => ({
  ok: true,
  value: { content: '', toolCalls: [{ id, name, arguments: JSON.stringify(args) }] }
})

describe('runAgent', () => {
  it('answers directly when no tool is needed', async () => {
    const h = harness([say('Hi there.')])
    expect(await runAgent(h.deps, { task: 'hello', history: [] })).toEqual({
      ok: true,
      answer: 'Hi there.'
    })
    expect(h.seen[0]?.map((m) => m.role)).toEqual(['system', 'user'])
  })

  it('acting through the desktop, it is told web_use is how it acts in this tab', async () => {
    const h = harness([say('ok')])
    await runAgent(
      { ...h.deps, actsThroughDesktop: true },
      { task: 'check this site', history: [] }
    )
    const system = String(h.seen[0]?.[0]?.content)
    expect(system).toContain('You act through web_use')
    expect(system).toContain('a whole-site check or review')
    // Not sent to page tools it does not have.
    expect(system).not.toContain('call navigate')
  })

  it('runs tools, feeds results back, and returns the final answer', async () => {
    const h = harness(
      [call('read_page', {}, 'a'), call('click', { id: 2 }, 'b'), say('Added to cart.')],
      async (a) =>
        a.tool === 'read_page'
          ? { ok: true, output: 'page text', untrusted: true }
          : { ok: true, output: 'Clicked', label: 'Clicking "Add to cart"' }
    )
    const result = await runAgent(h.deps, {
      task: 'add it',
      history: [{ role: 'user', content: 'earlier' }]
    })
    expect(result).toEqual({ ok: true, answer: 'Added to cart.' })
    expect(h.actions).toEqual([{ tool: 'read_page' }, { tool: 'click', id: 2 }])
    const last = h.seen.at(-1) ?? []
    expect(last.map((m) => m.role)).toEqual([
      'system',
      'user',
      'user',
      'assistant',
      'tool',
      'assistant',
      'tool'
    ])
    expect(last[4]).toMatchObject({
      role: 'tool',
      tool_call_id: 'a',
      content: '<page-content>\npage text\n</page-content>'
    })
    expect(last[6]).toMatchObject({ role: 'tool', tool_call_id: 'b', content: 'Clicked' })
    expect(h.steps).toEqual([
      { id: 'step-1', label: 'Reading the page', status: 'running' },
      {
        id: 'step-1',
        label: 'Reading the page',
        status: 'done',
        summary: 'Read the page.',
        ms: 5
      },
      { id: 'step-2', label: 'Clicking element 2', status: 'running' },
      {
        id: 'step-2',
        label: 'Clicking "Add to cart"',
        status: 'done',
        summary: 'Step finished.',
        ms: 5
      }
    ])
  })

  it('reports an invalid tool call to the model instead of running it', async () => {
    const h = harness([call('navigate', { url: 'javascript:alert(1)' }), say('Sorry.')])
    await runAgent(h.deps, { task: 'x', history: [] })
    expect(h.actions).toEqual([])
    expect(h.seen[1]?.at(-1)).toMatchObject({
      role: 'tool',
      content: 'Error: navigate needs an http(s) URL.'
    })
    expect(h.steps[0]?.status).toBe('failed')
  })

  it('turns a thrown tool into an error result and keeps going', async () => {
    const h = harness([call('click', { id: 1 }), say('Could not.')], async () => {
      throw new Error('tab closed')
    })
    expect(await runAgent(h.deps, { task: 'x', history: [] })).toEqual({
      ok: true,
      answer: 'Could not.'
    })
    expect(h.seen[1]?.at(-1)).toMatchObject({ content: 'Error: tab closed' })
    expect(h.steps.at(-1)?.status).toBe('failed')
  })

  it('stringifies a non-Error throw', async () => {
    const h = harness([call('click', { id: 1 }), say('ok')], async () => {
      throw 'nope'
    })
    await runAgent(h.deps, { task: 'x', history: [] })
    expect(h.seen[1]?.at(-1)).toMatchObject({ content: 'Error: nope' })
  })

  it('at the step budget, asks once for a summary with tools off', async () => {
    const h = harness([
      ...Array.from({ length: 3 }, () => call('scroll', { direction: 'down' })),
      say('Scrolled three times; the price is still not shown.')
    ])
    const calls: Array<{ noTools?: boolean } | undefined> = []
    const complete = h.deps.complete
    h.deps.complete = (messages, options) => {
      calls.push(options)
      return complete(messages, options)
    }
    expect(await runAgent(h.deps, { task: 'x', history: [], maxSteps: 3 })).toEqual({
      ok: true,
      answer: 'Scrolled three times; the price is still not shown.'
    })
    expect(h.actions).toHaveLength(3)
    expect(calls.at(-1)).toEqual({ noTools: true })
    expect(h.seen.at(-1)?.at(-1)).toMatchObject({ role: 'user', content: FINAL_ANSWER_PROMPT })
  })

  it('never runs more actions than the limit, even from one reply with several calls', async () => {
    // Review finding: the limit was checked per reply, then every call in it ran.
    const many: GatewayResult<Completion> = {
      ok: true,
      value: {
        content: '',
        toolCalls: ['a', 'b', 'c'].map((id) => ({
          id,
          // Reading, not acting: one reply may only act on the page once anyway.
          name: 'read_page',
          arguments: '{}'
        }))
      }
    }
    const h = harness([many, say('Done.')])
    await runAgent(h.deps, { task: 'x', history: [], maxSteps: 2 })
    expect(h.actions).toHaveLength(2)
    // Every call still has its answer, as the model's API requires.
    const answered = h.seen
      .at(-1)!
      .filter((m) => m.role === 'tool')
      .map((m) => m.tool_call_id)
    expect(answered).toEqual(['a', 'b', 'c'])
  })

  it('falls back to the step-limit message when the summary is empty or a tool call', async () => {
    for (const last of [say(''), call('scroll', { direction: 'down' })]) {
      const h = harness([call('scroll', { direction: 'down' }), last])
      expect(await runAgent(h.deps, { task: 'x', history: [], maxSteps: 1 })).toEqual({
        ok: true,
        answer: OUT_OF_STEPS
      })
      expect(h.actions).toHaveLength(1)
    }
  })

  it('surfaces a gateway failure', async () => {
    const h = harness([
      { ok: false, error: { kind: 'no-model-active', message: 'No model', retryable: true } }
    ])
    expect(await runAgent(h.deps, { task: 'x', history: [] })).toEqual({
      ok: false,
      kind: 'no-model-active',
      message: 'No model'
    })
  })

  it('stops before the next model call once aborted', async () => {
    const h = harness([call('read_page', {}), say('never')])
    h.deps.run = async () => {
      h.stop()
      return { ok: true, output: '' }
    }
    expect(await runAgent(h.deps, { task: 'x', history: [] })).toMatchObject({
      ok: false,
      kind: 'aborted'
    })
    expect(h.seen).toHaveLength(1)
  })

  it('stops between tool calls once aborted', async () => {
    const h = harness([
      {
        ok: true,
        value: {
          content: '',
          toolCalls: [
            { id: 'a', name: 'read_page', arguments: '{}' },
            { id: 'b', name: 'go_back', arguments: '{}' }
          ]
        }
      }
    ])
    h.deps.run = async (a) => {
      h.actions.push(a)
      h.stop()
      return { ok: true, output: '' }
    }
    expect(await runAgent(h.deps, { task: 'x', history: [] })).toMatchObject({ kind: 'aborted' })
    expect(h.actions).toEqual([{ tool: 'read_page' }])
  })

  it('never reports an empty reply as done: it nudges once, then answers', async () => {
    const h = harness([say(''), say('The cart has 2 items.')])
    expect(await runAgent(h.deps, { task: 'x', history: [] })).toEqual({
      ok: true,
      answer: 'The cart has 2 items.'
    })
    // The nudge is a user turn: a late system message breaks some chat templates.
    expect(h.seen[1]?.at(-1)).toEqual({ role: 'user', content: EMPTY_REPLY_NUDGE })
  })

  it('a nudged empty reply can still call a tool and carry on', async () => {
    const h = harness([say(''), call('read_page', {}), say('Read it.')])
    expect(await runAgent(h.deps, { task: 'x', history: [] })).toEqual({
      ok: true,
      answer: 'Read it.'
    })
    expect(h.actions).toEqual([{ tool: 'read_page' }])
  })

  it('says plainly when the model answers with nothing twice', async () => {
    const h = harness([say(''), say('  ')])
    expect(await runAgent(h.deps, { task: 'x', history: [] })).toEqual({
      ok: true,
      answer: NO_ANSWER
    })
    expect(h.seen).toHaveLength(2)
  })

  it('keeps only the latest page snapshot in the conversation', async () => {
    let n = 0
    const h = harness(
      [
        call('read_page', {}, 'a'),
        call('click', { id: 1 }, 'b'),
        call('read_page', {}, 'c'),
        say('ok')
      ],
      async (a) =>
        a.tool === 'read_page'
          ? { ok: true, output: `snapshot ${++n}`, untrusted: true }
          : { ok: true, output: 'Clicked' }
    )
    await runAgent(h.deps, { task: 'x', history: [] })
    const tools = (h.seen.at(-1) ?? []).filter((m) => m.role === 'tool')
    expect(tools.map((m) => m.content)).toEqual([
      PAGE_ELIDED,
      'Clicked',
      expect.stringContaining('snapshot 2')
    ])
  })

  it('carries only the recent chat history into a run', async () => {
    const h = harness([say('ok')])
    const history = Array.from({ length: 30 }, (_, i) => ({
      role: i % 2 ? ('assistant' as const) : ('user' as const),
      content: `turn ${i}`
    }))
    await runAgent(h.deps, { task: 'x', history })
    const sent = h.seen[0] ?? []
    expect(sent.length).toBeLessThan(history.length)
    expect(sent[1]).toMatchObject({ role: 'user' })
    expect(sent.at(-2)).toMatchObject({ content: 'turn 29' })
  })

  it('refuses a repeated action on an unchanged page, then stops and summarises', async () => {
    const h = harness(
      [
        call('read_page', {}),
        call('click', { id: 2 }),
        call('click', { id: 2 }),
        call('click', { id: 2 }),
        say('The button does nothing, so the order was not placed.')
      ],
      async (a) =>
        a.tool === 'read_page'
          ? { ok: true, output: 'same', untrusted: true }
          : { ok: true, output: 'Clicked' }
    )
    expect(await runAgent(h.deps, { task: 'x', history: [] })).toEqual({
      ok: true,
      answer: 'The button does nothing, so the order was not placed.'
    })
    // The click ran once; the repeats were refused with a reason the model can act on.
    expect(h.actions).toEqual([{ tool: 'read_page' }, { tool: 'click', id: 2 }])
    expect(h.seen[3]?.at(-1)).toMatchObject({ role: 'tool', content: REPEAT_REFUSED })
    expect(h.steps.filter((e) => e.status === 'failed')).toHaveLength(2)
    expect(h.seen.at(-1)?.at(-1)).toEqual({ role: 'user', content: STUCK_PROMPT })
  })

  it('runs one page action per batch; later ones wait for a fresh read_page', async () => {
    const h = harness([
      {
        ok: true,
        value: {
          content: '',
          toolCalls: [
            { id: 'a', name: 'click', arguments: '{"id":1}' },
            { id: 'b', name: 'click', arguments: '{"id":2}' },
            { id: 'c', name: 'search_chats', arguments: '{"query":"x"}' }
          ]
        }
      },
      say('ok')
    ])
    await runAgent(h.deps, { task: 'x', history: [] })
    // The second click used ids the first may have changed; the chat search is not a page action.
    expect(h.actions).toEqual([
      { tool: 'click', id: 1 },
      { tool: 'search_chats', query: 'x' }
    ])
    expect(h.seen[1]?.find((m) => m.role === 'tool' && m.tool_call_id === 'b')).toMatchObject({
      content: STALE_BATCH
    })
  })

  it('tells the model when its step budget is nearly spent, and not before', async () => {
    const early = harness([call('read_page', {}), say('ok')])
    await runAgent(early.deps, { task: 'x', history: [], maxSteps: 10 })
    expect(early.seen[1]?.at(-1)?.content).not.toMatch(/Step/)
    const late = harness([call('read_page', {}), say('ok')])
    await runAgent(late.deps, { task: 'x', history: [], maxSteps: 4 })
    expect(late.seen[1]?.at(-1)?.content).toMatch(/\[Step 1 of 4\. Finish soon\.\]$/)
  })

  it('reads the tab first and gives the page with the task, so it never asks for it', async () => {
    // Reported: with the page open, the model answered "I don't have access to your account"
    // because it never called read_page. The desktop's web loop gives the page every step.
    const h = harness([say('Started both instances.')])
    h.deps.observe = async () => ({ ok: true, output: 'EC2 console: i-1 stopped', untrusted: true })
    await runAgent(h.deps, { task: 'start the stopped instances', history: [] })
    const first = h.seen[0]?.at(-1)
    expect(first).toMatchObject({ role: 'user' })
    expect(first?.content).toContain('start the stopped instances')
    expect(first?.content).toMatch(/<page-content>\nEC2 console: i-1 stopped\n<\/page-content>/)
    expect(h.steps.map((e) => e.label)).toContain('Reading the page')
  })

  it('says where it stands when the tab cannot be read, so it navigates there itself', async () => {
    // Reported from a new tab: "go to x.com and search" and the model did not know it was in
    // the browser. It now hears that its tab is blank and that navigate opens sites in it.
    const h = harness([say('ok')])
    h.deps.observe = async () => ({ ok: false, output: 'Error: Browser pages cannot be read.' })
    await runAgent(h.deps, { task: 'go to x.com', history: [] })
    const first = h.seen[0]?.at(-1)?.content ?? ''
    expect(first).toMatch(/^go to x\.com\n\n/)
    expect(first).toContain("The user's tab cannot be read (Browser pages cannot be read).")
    expect(first).toContain('call navigate with its URL: it opens in this tab')
    expect(first).not.toContain('<page-content>')
    expect(h.steps.at(1)).toMatchObject({ status: 'done', summary: 'Nothing to read in this tab.' })
  })

  it('words an unreadable tab without a reason, too', () => {
    expect(unreadableTab(undefined)).toMatch(/^The user's tab cannot be read\. It may be a new tab/)
  })
})
