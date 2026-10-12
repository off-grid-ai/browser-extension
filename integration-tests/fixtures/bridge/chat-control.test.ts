import { describe, expect, it } from 'vitest'
import { chatHandlers } from './chat-handlers'
import { RPC_METHODS } from '../../../src/shared/bridge/protocol'
import type { ChatRequest } from '../../../src/shared/bridge/chat'
import { TASK_CONTROL_INTENTS } from '../../../src/shared/agent/task-view'
import { chatLink } from '../../../src/shared/desktop/chat-link'

// The panel's task row controls the task its Desktop run started: Pause, Continue, Resume, Take
// Over, Stop. The intents mirror @offgrid/automation's, which Desktop checks against too.

describe('chat.control', () => {
  it('is a bridge method, and the link sends it with the run and intent', async () => {
    expect(RPC_METHODS).toContain('chat.control')
    const sent: unknown[] = []
    const link = chatLink(async (method, params) => {
      sent.push([method, params])
      return true
    })
    expect(await link.controlChat('run-00000001', 'pause')).toBe(true)
    expect(sent).toEqual([['chat.control', { runId: 'run-00000001', intent: 'pause' }]])
  })

  it('passes every control intent through for the run', async () => {
    const seen: ChatRequest[] = []
    const handlers = chatHandlers<string>(async (request) => {
      seen.push(request)
      return true
    })
    for (const intent of TASK_CONTROL_INTENTS) {
      await handlers['chat.control']({ runId: 'run-00000001', intent }, 'b')
    }
    expect(seen).toEqual(
      TASK_CONTROL_INTENTS.map((intent) => ({ action: 'control', runId: 'run-00000001', intent }))
    )
  })

  it('refuses an unknown intent or a malformed run id', async () => {
    const handlers = chatHandlers<string>(async () => true)
    await expect(
      handlers['chat.control']({ runId: 'run-00000001', intent: 'delete' }, 'b')
    ).rejects.toThrow('invalid')
    await expect(
      handlers['chat.control']({ runId: '../private', intent: 'pause' }, 'b')
    ).rejects.toThrow('invalid')
  })
})

describe('chat.guide', () => {
  it('sends guidance for the run, and reads back whether the task took it', async () => {
    expect(RPC_METHODS).toContain('chat.guide')
    const link = chatLink(async (method, params) =>
      method === 'chat.guide' && params.text === 'I finished the CAPTCHA.'
        ? { accepted: true, reason: '' }
        : { accepted: false, reason: 'This chat has no running task.' }
    )
    expect(await link.guideChat('run-00000001', 'I finished the CAPTCHA.')).toEqual({
      accepted: true,
      reason: ''
    })
    expect(await link.guideChat('run-00000001', 'other')).toEqual({
      accepted: false,
      reason: 'This chat has no running task.'
    })
  })

  it('refuses empty or oversized guidance before it reaches the run', async () => {
    const handlers = chatHandlers<string>(async () => true)
    for (const params of [
      { runId: 'run-00000001', text: '  ' },
      { runId: 'run-00000001', text: 'x'.repeat(2001) },
      { runId: '../private', text: 'ok' }
    ]) {
      await expect(handlers['chat.guide'](params, 'b')).rejects.toThrow('invalid')
    }
  })
})
