import { MAX_MODEL_ID_CHARS, MAX_VOICE_ID_CHARS, MAX_SPEAK_TEXT_CHARS } from '../bridge/limits'
import { describe, expect, it } from 'vitest'
import { envelope, MESSAGE_SOURCE, parseRequest } from './contracts'

describe('parseRequest', () => {
  it.each(['probe', 'listModels', 'pageText', 'capture'])('accepts %s', (type) => {
    expect(parseRequest(envelope({ type }))).toEqual({ type })
  })

  // These are the security cases. The channel is shared with every other extension and
  // reachable from a context the page can influence, so anything unrecognized is dropped.
  it.each([
    ['null', null],
    ['undefined', undefined],
    ['a primitive', 'probe'],
    ['an array', []],
    ['an unenveloped payload', { type: 'probe' }],
    ['a foreign source', { source: 'other', payload: { type: 'probe' } }],
    ['a missing payload', { source: MESSAGE_SOURCE }],
    ['a null payload', { source: MESSAGE_SOURCE, payload: null }],
    ['a primitive payload', { source: MESSAGE_SOURCE, payload: 'probe' }],
    ['an unknown type', envelope({ type: 'exfiltrate' })],
    ['a non-string type', envelope({ type: 42 })],
    ['a missing type', envelope({})],
    ['the streaming chat type, which belongs on the port channel', envelope({ type: 'chat' })]
  ])('rejects %s', (_label, input) => {
    expect(parseRequest(input)).toBeNull()
  })

  it('returns a clean object, not the caller-supplied one', () => {
    // A cast would let attacker-controlled extra properties ride into the worker. The
    // validator rebuilds the value from the fields it verified.
    const hostile = envelope({ type: 'probe', __proto__: { polluted: true }, extra: 'payload' })
    const parsed = parseRequest(hostile)
    expect(parsed).toEqual({ type: 'probe' })
    expect(Object.keys(parsed as object)).toEqual(['type'])
  })
})

describe('parseRequest — requests with fields', () => {
  const WEBM = `data:audio/webm;base64,${btoa('x')}`

  it.each(['models.inventory', 'voices'])('accepts bare %s', (type) => {
    expect(parseRequest(envelope({ type }))).toEqual({ type })
  })

  it('accepts desktop settings requests only for a known section and a valid patch', () => {
    expect(parseRequest(envelope({ type: 'desktop.settings.watch' }))).toEqual({
      type: 'desktop.settings.watch'
    })
    expect(
      parseRequest(envelope({ type: 'desktop.settings.watch', since: 1_760_000_000_001 }))
    ).toEqual({
      type: 'desktop.settings.watch',
      since: 1_760_000_000_001
    })
    expect(parseRequest(envelope({ type: 'desktop.settings.watch', since: 'later' }))).toBeNull()
    expect(parseRequest(envelope({ type: 'desktop.settings.get', section: 'tools' }))).toEqual({
      type: 'desktop.settings.get',
      section: 'tools'
    })
    expect(
      parseRequest(
        envelope({
          type: 'desktop.settings.set',
          section: 'voice',
          patch: { voice: 'af_heart', x: 1 }
        })
      )
    ).toEqual({ type: 'desktop.settings.set', section: 'voice', patch: { voice: 'af_heart' } })
    for (const bad of [
      { type: 'desktop.settings.get', section: 'secrets' },
      { type: 'desktop.settings.set', section: 'voice', patch: { voice: 'a b' } },
      { type: 'desktop.settings.set', section: 'voice' }
    ]) {
      expect(parseRequest(envelope(bad))).toBeNull()
    }
  })

  it('accepts page.call only for an in-page Playwright tool with object args', () => {
    const ok = { type: 'page.call', tool: 'browser_click', args: { target: 'e1' } }
    expect(parseRequest(envelope(ok))).toEqual(ok)
    for (const bad of [
      { type: 'page.call', tool: 'browser_navigate', args: {} },
      { type: 'page.call', tool: 'browser_evaluate', args: {} },
      { type: 'page.call', tool: 'browser_click', args: ['e1'] },
      { type: 'page.call', tool: 'browser_click', args: null }
    ]) {
      expect(parseRequest(envelope(bad))).toBeNull()
    }
  })

  it.each(['models.pull', 'models.progress', 'models.cancel', 'models.delete'])(
    'refuses %s: downloading and deleting models stay in the desktop',
    (type) => {
      expect(parseRequest(envelope({ type, id: 'org/m' }))).toBeNull()
    }
  )

  it('accepts a chat library change only when it is a valid one', () => {
    const change = { kind: 'rename', id: 'chat-1', title: 'Synthetic title', at: 30 }
    expect(parseRequest(envelope({ type: 'chats.change', change, extra: 1 }))).toEqual({
      type: 'chats.change',
      change
    })
    expect(parseRequest(envelope({ type: 'chats.change' }))).toBeNull()
    expect(parseRequest(envelope({ type: 'chats.change', change: { kind: 'remove' } }))).toBeNull()
  })

  it.each(['chats.push', 'chats.delete'])('refuses %s: changes go through chats.change', (type) => {
    expect(parseRequest(envelope({ type, id: 'chat-1' }))).toBeNull()
  })

  it('accepts activate only with a known kind', () => {
    expect(parseRequest(envelope({ type: 'models.activate', id: 'k', kind: 'voice' }))).toEqual({
      type: 'models.activate',
      id: 'k',
      kind: 'voice'
    })
    expect(parseRequest(envelope({ type: 'models.activate', id: 'k', kind: 'speech' }))).toBeNull()
  })

  it('accepts a recording and rejects anything else', () => {
    expect(parseRequest(envelope({ type: 'transcribe', audio: WEBM }))).toEqual({
      type: 'transcribe',
      audio: WEBM
    })
    // Media format validation belongs to the shared bridge client, which returns a clear error.
    expect(
      parseRequest(envelope({ type: 'transcribe', audio: 'data:image/png;base64,AA' }))
    ).toEqual({ type: 'transcribe', audio: 'data:image/png;base64,AA' })
  })

  it('accepts speech text with an optional voice', () => {
    expect(parseRequest(envelope({ type: 'speak', text: 'hi' }))).toEqual({
      type: 'speak',
      text: 'hi'
    })
    expect(parseRequest(envelope({ type: 'speak', text: 'hi', voice: 'af_heart' }))).toEqual({
      type: 'speak',
      text: 'hi',
      voice: 'af_heart'
    })
  })

  it.each([{ text: '' }, { text: '   ' }, { text: 3 }, { text: 'hi', voice: 5 }])(
    'rejects speech %j',
    (fields) => {
      expect(parseRequest(envelope({ type: 'speak', ...fields }))).toBeNull()
    }
  )

  it.each(['agent.act', 'agent.snapshot'])('rejects removed request %s', (type) => {
    expect(parseRequest(envelope({ type, action: { tool: 'click', id: 3 } }))).toBeNull()
  })

  it('accepts pointer visibility requests', () => {
    expect(parseRequest(envelope({ type: 'agent.end' }))).toEqual({ type: 'agent.end' })
    expect(parseRequest(envelope({ type: 'agent.show' }))).toEqual({ type: 'agent.show' })
    expect(parseRequest(envelope({ type: 'autofill.choose' }))).toEqual({
      type: 'autofill.choose'
    })
  })

  it('accepts a tool probe for a model id', () => {
    expect(parseRequest(envelope({ type: 'tools.probe', model: 'qwen' }))).toEqual({
      type: 'tools.probe',
      model: 'qwen'
    })
    expect(parseRequest(envelope({ type: 'tools.probe' }))).toBeNull()
  })

  it('accepts a valid vault request and rejects a malformed one', () => {
    expect(
      parseRequest(envelope({ type: 'vault', request: { id: 'r1', type: 'status' } }))
    ).toEqual({
      type: 'vault',
      request: { id: 'r1', type: 'status' }
    })
    expect(
      parseRequest(envelope({ type: 'vault', request: { id: 'r1', type: 'exfiltrate' } }))
    ).toBeNull()
    expect(parseRequest(envelope({ type: 'vault' }))).toBeNull()
  })

  it('accepts fill commands only with a uuid or password and a trust flag', () => {
    expect(parseRequest(envelope({ type: 'vault.fill', uuid: 'u', isTrusted: true }))).toEqual({
      type: 'vault.fill',
      uuid: 'u',
      isTrusted: true
    })
    expect(parseRequest(envelope({ type: 'vault.fill', uuid: 'u' }))).toBeNull()
    expect(
      parseRequest(
        envelope({
          type: 'vault.fillPassword',
          tabId: 7,
          origin: 'https://shop.test',
          password: 'pw',
          isTrusted: false
        })
      )
    ).toEqual({
      type: 'vault.fillPassword',
      tabId: 7,
      origin: 'https://shop.test',
      password: 'pw',
      isTrusted: false
    })
    expect(
      parseRequest(
        envelope({
          type: 'vault.fillPassword',
          tabId: 7,
          origin: 'https://shop.test',
          password: '',
          isTrusted: true
        })
      )
    ).toBeNull()
    // The hand-off's one-click vault fill carries only the click's isTrusted: no password
    // crosses from the panel, so none can be injected or read on the way.
    expect(parseRequest(envelope({ type: 'vault.fillNewLogin', isTrusted: true }))).toEqual({
      type: 'vault.fillNewLogin',
      isTrusted: true
    })
    expect(parseRequest(envelope({ type: 'vault.fillNewLogin' }))).toBeNull()
    expect(
      parseRequest(envelope({ type: 'vault.fillNewLogin', isTrusted: 'yes', password: 'pw' }))
    ).toBeNull()
    expect(
      parseRequest(
        envelope({
          type: 'autofill.newPassword',
          origin: 'https://shop.test',
          password: 'x'.repeat(2000),
          isTrusted: true
        })
      )
    ).toBeNull()
    expect(
      parseRequest(
        envelope({
          type: 'autofill.newPassword',
          origin: 'https://shop.test',
          password: 'pw',
          isTrusted: true
        })
      )
    ).toMatchObject({
      password: 'pw'
    })
  })

  it('validates the item in an autofill command and keeps only a numeric code', () => {
    const item = {
      kind: 'login',
      title: 't',
      urls: ['https://a.test'],
      username: 'u',
      password: 'p'
    }
    expect(
      parseRequest(
        envelope({
          type: 'autofill.fill',
          item,
          isTrusted: true,
          origin: 'https://a.test',
          totp: '123456'
        })
      )
    ).toMatchObject({
      type: 'autofill.fill',
      totp: '123456'
    })
    expect(
      'totp' in
        (parseRequest(
          envelope({
            type: 'autofill.fill',
            item,
            isTrusted: true,
            origin: 'https://a.test',
            totp: 'abc'
          })
        ) as object)
    ).toBe(false)
    expect(
      parseRequest(envelope({ type: 'autofill.fill', item: { kind: 'login' }, isTrusted: true }))
    ).toBeNull()
    expect(parseRequest(envelope({ type: 'autofill.fill', item }))).toBeNull()
    // Without the origin it was released for, a saved item is never handed to a page.
    expect(parseRequest(envelope({ type: 'autofill.fill', item, isTrusted: true }))).toBeNull()
    // Only a literal true marks an in-field pick; anything else is dropped, not passed on.
    expect(
      parseRequest(
        envelope({
          type: 'autofill.fill',
          item,
          isTrusted: true,
          origin: 'https://a.test',
          inField: true
        })
      )
    ).toMatchObject({ inField: true })
    expect(
      parseRequest(
        envelope({
          type: 'autofill.fill',
          item,
          isTrusted: true,
          origin: 'https://a.test',
          inField: 'yes'
        })
      )
    ).not.toHaveProperty('inField')
  })

  it.each(['vault.site', 'autofill.scan', 'desktop.state', 'desktop.pair', 'chats.pull'])(
    'accepts bare %s',
    (type) => {
      expect(parseRequest(envelope({ type }))).toEqual({ type })
    }
  )

  it('does not treat Object.prototype names as request types', () => {
    expect(parseRequest(envelope({ type: 'toString' }))).toBeNull()
    expect(parseRequest(envelope({ type: 'constructor' }))).toBeNull()
  })
})

describe('envelope', () => {
  it('stamps the source so the other side can filter foreign traffic', () => {
    expect(envelope({ type: 'probe' }).source).toBe(MESSAGE_SOURCE)
  })

  it('round-trips through parseRequest', () => {
    // Guards the pair together: a change to either side that breaks the other fails here.
    expect(parseRequest(envelope({ type: 'capture' }))).toEqual({ type: 'capture' })
  })
})

it('passes oversized media fields to the shared boundary so callers receive a refusal', () => {
  const payloads = [
    { type: 'models.activate', id: 'x'.repeat(MAX_MODEL_ID_CHARS + 1), kind: 'text' },
    { type: 'speak', text: 'x'.repeat(MAX_SPEAK_TEXT_CHARS + 1) },
    { type: 'speak', text: 'hi', voice: 'x'.repeat(MAX_VOICE_ID_CHARS + 1) }
  ]
  for (const payload of payloads) expect(parseRequest(envelope(payload))).toEqual(payload)
})

it('admits a version choice only with a chat, a message and one step', () => {
  expect(
    parseRequest(envelope({ type: 'chats.selectVersion', id: 'c', messageId: 'm', direction: -1 }))
  ).toEqual({ type: 'chats.selectVersion', id: 'c', messageId: 'm', direction: -1 })
  for (const bad of [
    { type: 'chats.selectVersion', id: 'c', messageId: 'm', direction: 2 },
    { type: 'chats.selectVersion', id: '', messageId: 'm', direction: 1 },
    { type: 'chats.selectVersion', id: 'c', direction: 1 }
  ]) {
    expect(parseRequest(envelope(bad))).toBeNull()
  }
})
