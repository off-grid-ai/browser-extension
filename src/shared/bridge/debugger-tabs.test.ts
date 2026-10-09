import { describe, expect, it } from 'vitest'
import type { SocketEvent } from './socket'
import {
  createDebuggerTabs,
  DEBUGGER_PROTOCOL,
  type DebuggerApi,
  type DebuggerTarget
} from './debugger-tabs'

// chrome.debugger is the boundary replaced: a fake that records calls and can fire events.
function fakeDebugger() {
  const calls: Array<[string, DebuggerTarget, ...unknown[]]> = []
  let onEvent: (source: DebuggerTarget, method: string, params?: object) => void = () => {}
  let onDetach: (source: DebuggerTarget, reason: string) => void = () => {}
  const api: DebuggerApi = {
    attach: async (target, version) => void calls.push(['attach', target, version]),
    detach: async (target) => void calls.push(['detach', target]),
    sendCommand: async (target, method, params) => {
      calls.push(['send', target, method, params])
      return { result: { value: 2 } }
    },
    onEvent: { addListener: (l) => void (onEvent = l) },
    onDetach: { addListener: (l) => void (onDetach = l) }
  }
  return {
    api,
    calls,
    fire: (source: DebuggerTarget, method: string, params?: object) =>
      onEvent(source, method, params),
    detachedByChrome: (tabId: number, reason: string) => onDetach({ tabId }, reason)
  }
}

describe('debugger tabs', () => {
  it('attaches once, sends to the tab or a session in it, and detaches', async () => {
    const chrome = fakeDebugger()
    const tabs = createDebuggerTabs(chrome.api, () => {})
    await tabs.attach(7)
    await tabs.attach(7)
    expect(
      await tabs.send(7, { method: 'Runtime.evaluate', params: { expression: '1 + 1' } })
    ).toEqual({ result: { value: 2 } })
    await tabs.send(7, { method: 'Page.enable', params: {}, sessionId: 'frame-1' })
    await tabs.detach(7)
    await tabs.detach(7)
    expect(chrome.calls).toEqual([
      ['attach', { tabId: 7 }, DEBUGGER_PROTOCOL],
      ['send', { tabId: 7 }, 'Runtime.evaluate', { expression: '1 + 1' }],
      ['send', { tabId: 7, sessionId: 'frame-1' }, 'Page.enable', {}],
      ['detach', { tabId: 7 }]
    ])
  })

  it('refuses a command to a tab it has not attached', async () => {
    const tabs = createDebuggerTabs(fakeDebugger().api, () => {})
    await expect(tabs.send(9, { method: 'Runtime.evaluate', params: {} })).rejects.toThrow(
      'The debugger is not attached to that tab.'
    )
  })

  it("reports its tabs' protocol events and Chrome's detach, and no other tab's", async () => {
    const chrome = fakeDebugger()
    const events: SocketEvent[] = []
    const tabs = createDebuggerTabs(chrome.api, (event) => events.push(event))
    await tabs.attach(7)
    chrome.fire({ tabId: 7 }, 'Page.loadEventFired', { timestamp: 1 })
    chrome.fire({ tabId: 7, sessionId: 'frame-1' }, 'Runtime.consoleAPICalled')
    chrome.fire({ tabId: 8 }, 'Page.loadEventFired', {})
    // The user pressed Cancel on Chrome's bar: the desktop hears it, and the tab is let go.
    chrome.detachedByChrome(7, 'canceled_by_user')
    chrome.detachedByChrome(8, 'target_closed')
    expect(events).toEqual([
      {
        event: 'cdp.event',
        tabId: 7,
        data: { method: 'Page.loadEventFired', params: { timestamp: 1 } }
      },
      {
        event: 'cdp.event',
        tabId: 7,
        data: { method: 'Runtime.consoleAPICalled', params: {}, sessionId: 'frame-1' }
      },
      { event: 'cdp.detached', tabId: 7, data: { reason: 'canceled_by_user' } }
    ])
    await expect(tabs.send(7, { method: 'Runtime.evaluate', params: {} })).rejects.toThrow(
      'not attached'
    )
  })
})
