import { describe, expect, it } from 'vitest'
import {
  ERROR_COPY,
  DESKTOP_SENTENCES,
  GENERIC_DESKTOP_ERROR,
  Unauthorized,
  desktopErrorCopy
} from './desktop-errors'

describe('Desktop error copy', () => {
  it.each(Object.entries(ERROR_COPY))('maps %s', (code, copy) => {
    expect(desktopErrorCopy(code)).toBe(copy)
    expect(desktopErrorCopy(new Error(code))).toBe(copy)
    expect(desktopErrorCopy(copy)).toBe(copy)
  })
  it.each(DESKTOP_SENTENCES)('keeps known copy: %s', (copy) => {
    expect(desktopErrorCopy(copy)).toBe(copy)
  })
  it.each([
    'unknown_code',
    'chats_unavailable',
    '',
    '   ',
    'Error: secret at handler (/private/source.ts:10:2)',
    'Error: secret\n    at handler (/private/source.ts:10:2)',
    'First line.\nSecond line.',
    'x'.repeat(1000),
    'Unknown internal sentence.',
    'constructor',
    null,
    42
  ])('hides unknown details: %s', (value) => {
    expect(desktopErrorCopy(value)).toBe(GENERIC_DESKTOP_ERROR)
  })
  it('gives a rejected pairing a non-empty message', () => {
    expect(new Unauthorized().message).toBe(ERROR_COPY.unauthorized)
  })
})
