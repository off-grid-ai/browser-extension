import { describe, expect, it } from 'vitest'
import {
  composerMode,
  composerPlaceholder,
  keyAction,
  nextToSend,
  sendNowKeys,
  type ComposerKey,
  takesSuggestion
} from './composer-keys'

const enter = (over: Partial<ComposerKey> = {}): ComposerKey => ({
  key: 'Enter',
  shift: false,
  mod: false,
  composing: false,
  ...over
})
const idle = { enterToSend: true, busy: false }
const busy = { enterToSend: true, busy: true }

describe('keyAction', () => {
  it('sends on Enter, and on Cmd/Ctrl+Enter, when nothing is running', () => {
    expect(keyAction(enter(), idle)).toBe('send')
    expect(keyAction(enter({ mod: true }), idle)).toBe('send')
  })

  it('queues on Enter while a reply is running', () => {
    expect(keyAction(enter(), busy)).toBe('queue')
  })

  it('sends now on Cmd/Ctrl+Enter while a reply is running', () => {
    expect(keyAction(enter({ mod: true }), busy)).toBe('sendNow')
  })

  it('leaves Shift+Enter, other keys and IME composition to the text box', () => {
    expect(keyAction(enter({ shift: true }), idle)).toBe('none')
    expect(keyAction(enter({ shift: true }), busy)).toBe('none')
    expect(keyAction(enter({ key: 'a' }), idle)).toBe('none')
    expect(keyAction(enter({ composing: true }), busy)).toBe('none')
  })

  it('with Enter set to newline, only Cmd/Ctrl+Enter acts', () => {
    expect(keyAction(enter(), { enterToSend: false, busy: false })).toBe('none')
    expect(keyAction(enter(), { enterToSend: false, busy: true })).toBe('none')
    expect(keyAction(enter({ mod: true }), { enterToSend: false, busy: true })).toBe('sendNow')
  })
})

describe('sendNowKeys', () => {
  it("names the chord the user's keyboard has", () => {
    expect(sendNowKeys('MacIntel')).toBe('Cmd+Enter')
    expect(sendNowKeys('Win32')).toBe('Ctrl+Enter')
    expect(sendNowKeys('Linux x86_64')).toBe('Ctrl+Enter')
  })
})

describe('nextToSend', () => {
  it('sends what is queued together, in order, without blanks', () => {
    expect(nextToSend([{ text: ' first ' }, { text: '' }, { text: 'second' }])).toEqual({
      text: 'first\n\nsecond',
      rest: []
    })
  })

  it('sends a message marked "now" on its own, first, and keeps the rest queued', () => {
    expect(nextToSend([{ text: 'a' }, { text: 'b', now: true }, { text: 'c' }])).toEqual({
      text: 'b',
      rest: [{ text: 'a' }, { text: 'c' }]
    })
  })

  it('has nothing to send for an empty queue', () => {
    expect(nextToSend([])).toBeNull()
    expect(nextToSend([{ text: '  ' }])).toBeNull()
  })
})

describe('composerPlaceholder', () => {
  const base = { recording: false, busy: false, mode: 'chat' as const, sendNowKeys: 'Ctrl+Enter' }
  it("says each mode's prompt", () => {
    expect(composerPlaceholder(base)).toBe('Ask anything')
    expect(composerPlaceholder({ ...base, mode: 'image' })).toBe('Describe an image')
    expect(composerPlaceholder({ ...base, mode: 'agent' })).toBe('What should I do on this page?')
  })
  it('names the queue keys while a reply runs', () => {
    expect(composerPlaceholder({ ...base, busy: true })).toBe(
      'Enter to queue, Ctrl+Enter to send now'
    )
  })
  it('says it is listening while recording, above all', () => {
    expect(composerPlaceholder({ ...base, busy: true, recording: true })).toBe('Listening...')
  })
})

describe('composerMode', () => {
  const tools = (t: 'yes' | 'maybe' | 'no', imageGeneration = true) => ({
    tools: t,
    imageGeneration
  })

  it('is Agent by default once the model calls tools, chat until it is known', () => {
    expect(composerMode(null, tools('yes'))).toBe('agent')
    expect(composerMode(null, tools('maybe'))).toBe('chat')
    expect(composerMode(null, tools('no'))).toBe('chat')
  })

  it("keeps the user's pick", () => {
    expect(composerMode('chat', tools('yes'))).toBe('chat')
    expect(composerMode('agent', tools('maybe'))).toBe('agent')
    expect(composerMode('image', tools('yes'))).toBe('image')
  })

  it('shows chat for a mode the model cannot serve', () => {
    expect(composerMode('agent', tools('no'))).toBe('chat')
    expect(composerMode('image', tools('yes', false))).toBe('chat')
  })
})

describe('takesSuggestion', () => {
  const tab = { key: 'Tab', shift: false, composing: false }
  it('takes the suggestion on Tab in an empty composer', () => {
    expect(takesSuggestion(tab, '', 'Open the reviews')).toBe(true)
    expect(takesSuggestion(tab, '   ', 'Open the reviews')).toBe(true)
  })
  it('leaves Tab alone otherwise', () => {
    expect(takesSuggestion(tab, 'typing', 'Open the reviews')).toBe(false)
    expect(takesSuggestion(tab, '', null)).toBe(false)
    expect(takesSuggestion({ ...tab, shift: true }, '', 'x y z')).toBe(false)
    expect(takesSuggestion({ ...tab, composing: true }, '', 'x y z')).toBe(false)
    expect(takesSuggestion({ ...tab, key: 'Enter' }, '', 'x y z')).toBe(false)
  })
})
