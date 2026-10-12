import { describe, expect, it } from 'vitest'
import {
  ERROR_COPY,
  GENERIC_DESKTOP_ERROR,
  Unauthorized,
  desktopErrorCopy,
  eventErrorCopy
} from './desktop-errors'

const vision =
  'This model cannot read images. Activate a model with a vision projector in Off Grid AI Desktop, or send the question without the screenshot.'
const tooLong =
  'The reply is too long for the browser. Open it in Off Grid AI Desktop to read the rest.'

describe('Desktop error copy', () => {
  it.each(Object.entries(ERROR_COPY))('maps %s', (code, copy) => {
    expect(desktopErrorCopy(code)).toBe(copy)
    expect(desktopErrorCopy(new Error(code))).toBe(copy)
    expect(desktopErrorCopy(copy)).toBe(copy)
    expect(desktopErrorCopy(` Error: ${code} `)).toBe(copy)
  })
  it.each(['unknown_code', 'constructor', 'x'.repeat(1000)])(
    'uses generic copy for unknown code: %s',
    (code) => {
      expect(desktopErrorCopy(code)).toBe(GENERIC_DESKTOP_ERROR)
      expect(desktopErrorCopy(new Error(code))).toBe(GENERIC_DESKTOP_ERROR)
    }
  )
  it.each([
    'pro_required',
    'models_unavailable',
    'audio_unavailable',
    'invalid',
    'invalid audio base64',
    'invalid audio mimeType',
    'invalid voice',
    'tool_unavailable',
    'chats_unavailable'
  ] as const)('gives specific plain-language copy for %s', (code) => {
    expect(desktopErrorCopy(code)).toBe(ERROR_COPY[code])
    expect(desktopErrorCopy(code)).not.toBe(code)
    expect(desktopErrorCopy(code)).not.toBe(GENERIC_DESKTOP_ERROR)
  })
  it.each([vision, tooLong, 'Unknown internal sentence.', '<b>Desktop failed.</b>'])(
    'keeps Desktop sentences as text: %s',
    (copy) => {
      expect(desktopErrorCopy(copy)).toBe(copy)
      expect(desktopErrorCopy(new Error(copy))).toBe(copy)
    }
  )
  it('caps a sentence at 600 characters including the ellipsis', () => {
    const copy = `Desktop failed. ${'x'.repeat(600)}`
    expect(desktopErrorCopy(copy)).toBe(`${copy.slice(0, 599)}…`)
    expect(desktopErrorCopy(copy)).toHaveLength(600)
    expect(desktopErrorCopy(copy.slice(0, 600))).toBe(copy.slice(0, 600))
  })
  it.each([
    'Error: ',
    "Error invoking remote method 'x': ",
    "Error invoking remote method 'x': Error: "
  ])('strips the prefix %s', (prefix) => {
    expect(desktopErrorCopy(`${prefix}${vision}`)).toBe(vision)
  })
  it('trims and collapses whitespace', () => {
    expect(desktopErrorCopy('  First line.\n\t Second   line.  ')).toBe('First line. Second line.')
  })
  it.each(['', '   ', '\n\t', 'Error: ', null, undefined, 42, {}, [], new Error('')])(
    'uses generic copy for an empty or non-string message: %s',
    (value) => {
      expect(desktopErrorCopy(value)).toBe(GENERIC_DESKTOP_ERROR)
    }
  )
  it('gives a rejected pairing a non-empty message', () => {
    expect(new Unauthorized().message).toBe(ERROR_COPY.unauthorized)
  })
  it.each([vision, tooLong])('keeps Desktop event sentences: %s', (copy) => {
    expect(eventErrorCopy(copy, 'desktop')).toBe(copy)
  })
  it('keeps aborted event cleanup and other transport semantics', () => {
    expect(eventErrorCopy(' Error: Stopped. ', 'aborted')).toBe('Stopped.')
    expect(eventErrorCopy('  Error: network\n failure  ', 'network')).toBe(
      'Error: network\n failure'
    )
    expect(eventErrorCopy('   ', 'network')).toBe(GENERIC_DESKTOP_ERROR)
  })
})
