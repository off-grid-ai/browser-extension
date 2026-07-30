import { describe as group, expect, it } from 'vitest'
import {
  classify,
  classifyStreamFailure,
  describe as describeFailure,
  type GatewayFailure
} from './errors'

group('classify', () => {
  it('treats a fetch rejection as the desktop app not running', () => {
    const r = classify({ error: new TypeError('Failed to fetch') })
    expect(r.kind).toBe('gateway-unreachable')
    expect(r.retryable).toBe(true)
  })

  it('recognizes an abort and does not report it as a failure', () => {
    const abort = Object.assign(new Error('aborted'), { name: 'AbortError' })
    const r = classify({ error: abort })
    expect(r.kind).toBe('aborted')
    expect(r.retryable).toBe(false)
  })

  it('treats a bare 404 as something else squatting on the port', () => {
    expect(classify({ status: 404 }).kind).toBe('not-the-gateway')
  })

  it('treats a 404 that mentions the model as no model active', () => {
    expect(classify({ status: 404, body: '{"error":"model_not_found"}' }).kind).toBe(
      'no-model-active'
    )
  })

  it('treats a 409 as no model active', () => {
    expect(classify({ status: 409 }).kind).toBe('no-model-active')
  })

  it('detects the no-model message regardless of status or casing', () => {
    expect(classify({ status: 400, body: 'No Active Model' }).kind).toBe('no-model-active')
  })

  it('maps a 5xx to generation failed', () => {
    expect(classify({ status: 503 }).kind).toBe('generation-failed')
  })

  it('maps an unexplained missing status to a dropped stream', () => {
    expect(classify({}).kind).toBe('stream-interrupted')
  })

  it('prefers the thrown error over any status that came with it', () => {
    const r = classify({ error: new TypeError('boom'), status: 500 })
    expect(r.kind).toBe('gateway-unreachable')
  })
})

group('classify — no vision projector', () => {
  // The desktop throws 'Active chat model does not support image input (no vision projector)'.
  // This string is the ONLY reliable vision signal: /v1/models under-reports capability, so
  // the extension attempts the request and reads this on failure.
  it.each([
    'Active chat model does not support image input (no vision projector)',
    '{"error":"no vision projector"}',
    'does not support image input',
    'no mmproj loaded'
  ])('recognizes %s', (body) => {
    expect(classify({ status: 400, body }).kind).toBe('no-vision-support')
  })

  it('is checked BEFORE the generic model checks', () => {
    // The projector message contains the word "model", so the other ordering would tell a
    // user who already has a model active to go activate one.
    const body = 'Active chat model does not support image input (no vision projector)'
    expect(classify({ status: 400, body }).kind).not.toBe('no-model-active')
  })

  it('is not retryable, because only changing the model can help', () => {
    expect(classify({ status: 400, body: 'no vision projector' }).retryable).toBe(false)
  })

  it('does not fire on an unrelated model error', () => {
    expect(classify({ status: 409, body: 'no active model' }).kind).toBe('no-model-active')
  })
})

group('classifyStreamFailure', () => {
  it('reports a mid-stream transport error as an interrupted stream', () => {
    // NOT gateway-unreachable. The gateway was demonstrably reachable a moment earlier, so
    // telling the user to start the desktop app sends them to fix a working thing. This was
    // a real defect caught by the truncated-stream e2e.
    const r = classifyStreamFailure(new TypeError('network error'))
    expect(r.kind).toBe('stream-interrupted')
    expect(r.message).not.toMatch(/not running/i)
  })

  it('still recognizes an abort as an abort', () => {
    const abort = Object.assign(new Error('stop'), { name: 'AbortError' })
    expect(classifyStreamFailure(abort).kind).toBe('aborted')
  })

  it('differs from classify() for the SAME error', () => {
    // Pins the distinction itself: pre-connect and mid-stream failures are different
    // diagnoses of the same thrown value, and collapsing them is the bug.
    const error = new TypeError('Failed to fetch')
    expect(classify({ error }).kind).toBe('gateway-unreachable')
    expect(classifyStreamFailure(error).kind).toBe('stream-interrupted')
  })
})

group('describe', () => {
  const kinds: GatewayFailure[] = [
    'gateway-unreachable',
    'not-the-gateway',
    'no-model-active',
    'no-vision-support',
    'generation-failed',
    'stream-interrupted',
    'aborted'
  ]

  it('has a message for every failure kind', () => {
    for (const kind of kinds) {
      expect(describeFailure(kind).message.length).toBeGreaterThan(0)
    }
  })

  it('follows the brand voice — no em dashes, no exclamation marks', () => {
    // CLAUDE.md "Copy & content standards". Enforced rather than reviewed, because
    // user-visible strings are exactly where the voice quietly drifts.
    for (const kind of kinds) {
      const { message } = describeFailure(kind)
      expect(message, `${kind} uses an em dash`).not.toMatch(/—/)
      expect(message, `${kind} uses an exclamation mark`).not.toMatch(/!/)
      expect(message, `${kind} uses a curly quote`).not.toMatch(/[""'']/)
    }
  })
})
