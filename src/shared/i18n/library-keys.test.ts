import { describe, expect, it } from 'vitest'
import { keyOf } from '@offgrid/i18n'
import english from '@offgrid/i18n/catalogs/en/extension.json'
import { LIBRARY_KEYS } from './library-keys'

describe('the ui library words', () => {
  it('are all in the extension catalog, so the page can show them translated', () => {
    const missing = LIBRARY_KEYS.filter((text) => !(keyOf(text).key in english))
    expect(missing).toEqual([])
  })
})
