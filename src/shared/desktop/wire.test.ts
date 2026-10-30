import { describe, expect, it } from 'vitest'
import { parseFeatures } from './wire'

const features = { pro: true, chats: true, tools: true, connectors: true, vault: true }

describe('browser chat features', () => {
  it('reads the numeric capability', () => {
    expect(parseFeatures({ ...features, browserChat: 2 })).toEqual({ ...features, browserChat: 2 })
  })
  it.each([undefined, '2', null, true])(
    'defaults an absent or non-number capability %j to zero',
    (browserChat) => {
      expect(parseFeatures({ ...features, browserChat })?.browserChat).toBe(0)
    }
  )
  it('defaults a missing field to zero without removing other features', () => {
    expect(parseFeatures(features)).toEqual({ ...features, browserChat: 0 })
  })
})

describe('the writing feature', () => {
  it('is on only when the desktop says true (Pro on)', () => {
    expect(parseFeatures({ ...features, writing: true })?.writing).toBe(true)
    expect(parseFeatures({ ...features, writing: 'yes' })?.writing).toBeUndefined()
    expect(parseFeatures(features)?.writing).toBeUndefined()
  })
})
