import { describe, expect, it } from 'vitest'
import { browserChatError } from './chat-capability'
import type { LinkState } from './link'

const state: LinkState = {
  mode: 'sync',
  definitive: true,
  paired: true,
  deviceName: 'Browser',
  desktopName: 'Desktop',
  features: { pro: true, chats: true, tools: true, connectors: true, vault: true }
}

describe('browser chat capability', () => {
  it.each([0, undefined, 1])('blocks capability %j with the exact update copy', (browserChat) => {
    expect(
      browserChatError({
        ...state,
        features: { ...state.features!, ...(browserChat === undefined ? {} : { browserChat }) }
      })
    ).toBe('Update Off Grid AI Desktop to chat from the browser.')
  })
  it('blocks a state without features', () => {
    const { features: _features, ...absent } = state
    expect(browserChatError(absent)).toBe('Update Off Grid AI Desktop to chat from the browser.')
  })
  it('allows capability 2', () => {
    expect(
      browserChatError({ ...state, features: { ...state.features!, browserChat: 2 } })
    ).toBeUndefined()
  })
})
