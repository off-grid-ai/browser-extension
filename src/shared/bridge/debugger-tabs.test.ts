import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SocketEvent } from './socket'
import {
  createDebuggerTabs,
  DEBUGGER_PROTOCOL,
  type DebuggerApi,
  type DebuggerTarget,
  FOREIGN_FRAME_REFUSAL,
  ATTACH_TRIES,
  FRAME_QUALITY,
  QUICK_COMMAND_MS
} from './debugger-tabs'

// chrome.debugger is the boundary replaced: a fake that records calls and can fire events.
function fakeDebugger(
  answer: (method: string) => Promise<unknown> = async () => ({ result: { value: 2 } })
) {
  const calls: Array<[string, DebuggerTarget, ...unknown[]]> = []
  let onEvent: (source: DebuggerTarget, method: string, params?: object) => void = () => {}
  let onDetach: (source: DebuggerTarget, reason: string) => void = () => {}
  const api: DebuggerApi = {
    attach: async (target, version) => void calls.push(['attach', target, version]),
    detach: async (target) => void calls.push(['detach', target]),
    sendCommand: async (target, method, params) => {
      calls.push(['send', target, method, params])
      return answer(method)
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
      ['send', { tabId: 7 }, 'Emulation.setFocusEmulationEnabled', { enabled: false }],
      ['send', { tabId: 7 }, 'Emulation.setFocusEmulationEnabled', { enabled: true }],
      ['send', { tabId: 7 }, 'Runtime.evaluate', { expression: '1 + 1' }],
      ['send', { tabId: 7, sessionId: 'frame-1' }, 'Page.enable', {}],
      ['detach', { tabId: 7 }]
    ])
  })

  it('names the other extensions whose frames made Chrome drop the debugger', async () => {
    // Found on a real sign-up page: Chrome detached the debugger (target_closed) a moment after
    // it attached, and the frame that caused it was hidden from the page.
    const chrome = fakeDebugger()
    const events: SocketEvent[] = []
    const tabs = createDebuggerTabs(chrome.api, (event) => events.push(event), {
      find: async (tabId) => (tabId === 7 ? ['hdokiejnpimakedhajhdlcegeplioahd'] : []),
      clear: async () => 0
    })
    await tabs.attach(7)
    chrome.detachedByChrome(7, 'target_closed')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(events).toEqual([
      {
        event: 'cdp.detached',
        tabId: 7,
        data: { reason: 'target_closed', extensions: ['hdokiejnpimakedhajhdlcegeplioahd'] }
      }
    ])
  })

  it('names the extension when Chrome refuses to attach because of its frame', async () => {
    // Found live: LastPass keeps webclient-infield.html in a closed shadow root on sign-in pages.
    const chrome = fakeDebugger()
    const refusing = {
      ...chrome.api,
      attach: async () => {
        throw new Error(FOREIGN_FRAME_REFUSAL)
      }
    }
    const tabs = createDebuggerTabs(refusing, () => {}, {
      find: async () => ['hdokiejnpimakedhajhdlcegeplioahd'],
      clear: async () => 0
    })
    await expect(tabs.attach(7)).rejects.toThrow(`${FOREIGN_FRAME_REFUSAL} (LastPass)`)
    const unnamed = createDebuggerTabs(refusing, () => {})
    await expect(unnamed.attach(7)).rejects.toThrow(
      new RegExp(`${FOREIGN_FRAME_REFUSAL.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}$`)
    )
    const other = createDebuggerTabs(
      {
        ...chrome.api,
        attach: async () => {
          throw new Error('Another debugger is already attached')
        }
      },
      () => {},
      { find: async () => ['hdokiejnpimakedhajhdlcegeplioahd'], clear: async () => 1 }
    )
    await expect(other.attach(7)).rejects.toThrow(/^Another debugger is already attached$/)
  })

  it("clears another extension's frames and attaches again, as playwriter does", async () => {
    // Found live: LastPass's in-field frame made Chrome refuse every attach on a sign-up page.
    const chrome = fakeDebugger()
    let blocked = true
    const cleared: number[] = []
    const api = {
      ...chrome.api,
      attach: async (target: { tabId?: number }, version: string) => {
        if (blocked) throw new Error(FOREIGN_FRAME_REFUSAL)
        return chrome.api.attach(target, version)
      }
    }
    const tabs = createDebuggerTabs(api, () => {}, {
      find: async () => ['hdokiejnpimakedhajhdlcegeplioahd'],
      clear: async (tabId) => {
        cleared.push(tabId)
        blocked = false
        return 1
      }
    })
    await tabs.attach(7)
    expect(cleared).toEqual([7])
    await expect(tabs.send(7, { method: 'Runtime.evaluate', params: {} })).resolves.toBeDefined()
  })

  it('gives up after a few tries when the frame keeps coming back, naming the extension', async () => {
    const chrome = fakeDebugger()
    let clears = 0
    const api = {
      ...chrome.api,
      attach: async () => {
        throw new Error(FOREIGN_FRAME_REFUSAL)
      }
    }
    const tabs = createDebuggerTabs(api, () => {}, {
      find: async () => ['hdokiejnpimakedhajhdlcegeplioahd'],
      clear: async () => {
        clears += 1
        return 1
      }
    })
    await expect(tabs.attach(7)).rejects.toThrow(`${FOREIGN_FRAME_REFUSAL} (LastPass)`)
    expect(clears).toBe(ATTACH_TRIES - 1)
  })

  it("lets another extension's child frame go instead of passing it on", async () => {
    const chrome = fakeDebugger()
    const events: SocketEvent[] = []
    const tabs = createDebuggerTabs(chrome.api, (event) => events.push(event), {
      find: async () => [],
      clear: async () => 0,
      ownId: 'a'.repeat(32)
    })
    await tabs.attach(7)
    chrome.fire({ tabId: 7 }, 'Target.attachedToTarget', {
      sessionId: 'child-1',
      targetInfo: {
        url: 'chrome-extension://hdokiejnpimakedhajhdlcegeplioahd/webclient-infield.html'
      }
    })
    chrome.fire({ tabId: 7 }, 'Target.attachedToTarget', {
      sessionId: 'child-2',
      targetInfo: { url: 'https://newassets.hcaptcha.com/x' }
    })
    expect(chrome.calls).toContainEqual([
      'send',
      { tabId: 7 },
      'Target.detachFromTarget',
      { sessionId: 'child-1' }
    ])
    expect(
      events.map((e) => (e.data as { params?: { sessionId?: string } }).params?.sessionId)
    ).toEqual(['child-2'])
  })

  it('still reports the detach when the frame scan fails', async () => {
    const chrome = fakeDebugger()
    const events: SocketEvent[] = []
    const tabs = createDebuggerTabs(chrome.api, (event) => events.push(event), {
      find: async () => {
        throw new Error('Cannot access contents of the page.')
      },
      clear: async () => 0
    })
    await tabs.attach(7)
    chrome.detachedByChrome(7, 'target_closed')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(events).toEqual([{ event: 'cdp.detached', tabId: 7, data: { reason: 'target_closed' } }])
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
    await Promise.resolve()
    await Promise.resolve()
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

describe('a task tab in the background', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  const focusCalls = (calls: Array<[string, DebuggerTarget, ...unknown[]]>) =>
    calls.filter((c) => c[2] === 'Emulation.setFocusEmulationEnabled').map((c) => c[3])

  it('treats the tab as focused once attached, off then on so Chrome applies it', async () => {
    const chrome = fakeDebugger()
    await createDebuggerTabs(chrome.api, () => {}).attach(7)
    expect(focusCalls(chrome.calls)).toEqual([{ enabled: false }, { enabled: true }])
  })

  it("applies it again when the tab's own page navigates, not for a frame or child session", async () => {
    const chrome = fakeDebugger()
    const events: SocketEvent[] = []
    await createDebuggerTabs(chrome.api, (e) => events.push(e)).attach(7)
    chrome.calls.length = 0
    chrome.fire({ tabId: 7 }, 'Page.frameNavigated', { frame: { id: 'f1', parentId: 'top' } })
    chrome.fire({ tabId: 7, sessionId: 's1' }, 'Page.frameNavigated', { frame: { id: 's' } })
    await Promise.resolve()
    expect(focusCalls(chrome.calls)).toEqual([])
    chrome.fire({ tabId: 7 }, 'Page.frameNavigated', { frame: { id: 'top' } })
    await vi.waitFor(() =>
      expect(focusCalls(chrome.calls)).toEqual([{ enabled: false }, { enabled: true }])
    )
    // Desktop still gets every event.
    expect(events).toHaveLength(3)
  })

  it('does not hang when a dialog on the page holds focus emulation', async () => {
    vi.useFakeTimers()
    const chrome = fakeDebugger((method) =>
      method === 'Emulation.setFocusEmulationEnabled' ? new Promise(() => {}) : Promise.resolve({})
    )
    const tabs = createDebuggerTabs(chrome.api, () => {})
    const attached = tabs.attach(7)
    await vi.advanceTimersByTimeAsync(QUICK_COMMAND_MS)
    await expect(attached).resolves.toBeUndefined()
    // Attached all the same: the next command goes through.
    await expect(tabs.send(7, { method: 'Runtime.evaluate', params: {} })).resolves.toEqual({})
  })

  it("answers Page.bringToFront itself: the person's tab never changes", async () => {
    const chrome = fakeDebugger()
    const tabs = createDebuggerTabs(chrome.api, () => {})
    await tabs.attach(7)
    chrome.calls.length = 0
    expect(await tabs.send(7, { method: 'Page.bringToFront', params: {} })).toEqual({})
    expect(chrome.calls).toEqual([])
  })

  it('takes the screen by tab over the debugger, as a JPEG data URL', async () => {
    const chrome = fakeDebugger(async (method) =>
      method === 'Page.captureScreenshot' ? { data: 'AAAA' } : {}
    )
    const tabs = createDebuggerTabs(chrome.api, () => {})
    expect(await tabs.capture(7)).toBeNull()
    await tabs.attach(7)
    expect(await tabs.capture(7)).toBe('data:image/jpeg;base64,AAAA')
    expect(chrome.calls.at(-1)).toEqual([
      'send',
      { tabId: 7 },
      'Page.captureScreenshot',
      { format: 'jpeg', quality: FRAME_QUALITY }
    ])
  })

  it('has no screen when Chrome gives none, refuses, or takes too long', async () => {
    for (const answer of [
      async () => ({}),
      async () => ({ data: '' }),
      async () => {
        throw new Error('Unable to capture screenshot')
      }
    ]) {
      const tabs = createDebuggerTabs(fakeDebugger(answer).api, () => {})
      await tabs.attach(7)
      expect(await tabs.capture(7)).toBeNull()
    }
    vi.useFakeTimers()
    const stuck = fakeDebugger((method) =>
      method === 'Page.captureScreenshot' ? new Promise(() => {}) : Promise.resolve({})
    )
    const tabs = createDebuggerTabs(stuck.api, () => {})
    await tabs.attach(7)
    const shot = tabs.capture(7)
    await vi.advanceTimersByTimeAsync(QUICK_COMMAND_MS)
    await expect(shot).resolves.toBeNull()
  })
})
