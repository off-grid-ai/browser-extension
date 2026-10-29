import { describe, expect, it } from 'vitest'
import { busyWhile, listView } from './load-view'

describe('listView', () => {
  it('is loading until the first answer lands, whatever the count', () => {
    expect(listView(false, 0)).toBe('loading')
    expect(listView(false, 3)).toBe('loading')
  })
  it('is empty once loaded with no rows', () => {
    expect(listView(true, 0)).toBe('empty')
  })
  it('is ready once loaded with rows', () => {
    expect(listView(true, 2)).toBe('ready')
  })
})

describe('busyWhile', () => {
  it('marks the container busy only while loading', () => {
    expect(busyWhile('loading')).toBe(true)
    expect(busyWhile('empty')).toBeUndefined()
    expect(busyWhile('ready')).toBeUndefined()
  })
})
