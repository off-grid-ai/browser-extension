// Chrome's debugger (chrome.debugger), in memory. It is outside the extension: the worker's
// debugger-tabs code runs for real against it. Attach can be refused, as Chrome refuses while
// another extension's frame is in the tab; every command sent is kept; events fire on demand.

import type { DebuggerApi, DebuggerTarget } from '../../../src/shared/bridge/debugger-tabs'

type EventListener = (source: DebuggerTarget, method: string, params?: object) => void
type DetachListener = (source: DebuggerTarget, reason: string) => void

export function fakeDebugger() {
  const onEvent = new Set<EventListener>()
  const onDetach = new Set<DetachListener>()
  const state = {
    /** Errors the next attaches throw, in order; empty means attach succeeds. */
    refusals: [] as string[],
    /** Tabs currently attached. */
    attached: new Set<number>(),
    /** Every command sent, in order. */
    commands: [] as Array<{ target: DebuggerTarget; method: string; params?: object }>
  }
  const api: DebuggerApi = {
    attach: async (target) => {
      const refusal = state.refusals.shift()
      if (refusal) throw new Error(refusal)
      state.attached.add(target.tabId!)
    },
    detach: async (target) => void state.attached.delete(target.tabId!),
    sendCommand: async (target, method, params) => {
      state.commands.push(params === undefined ? { target, method } : { target, method, params })
      return {}
    },
    onEvent: { addListener: (listener) => void onEvent.add(listener) },
    onDetach: { addListener: (listener) => void onDetach.add(listener) }
  }
  return {
    api,
    state,
    /** Fire a protocol event from a tab, as Chrome does. */
    emit: (source: DebuggerTarget, method: string, params?: object) =>
      onEvent.forEach((listener) => listener(source, method, params))
  }
}
