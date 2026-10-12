import { afterEach, expect, it, vi } from 'vitest'
import { createDebuggerTabs } from '@shared/bridge/debugger-tabs'
import { clearForeignFrames, foreignFramesIn } from './task-tab'

vi.mock('webextension-polyfill', () => ({
  default: {
    runtime: { id: 'a'.repeat(32) },
    tabs: { onRemoved: { addListener: vi.fn() } }
  }
}))
vi.mock('./desktop', () => ({ desktop: {}, bridgeKeys: {} }))
vi.mock('./transport', () => ({ gatewayAddress: vi.fn() }))
vi.mock('@shared/bridge/debugger-tabs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@shared/bridge/debugger-tabs')>()
  return { ...actual, createDebuggerTabs: vi.fn(actual.createDebuggerTabs) }
})

afterEach(() => {
  vi.unstubAllGlobals()
})

it('wires the frame helpers and own id into the background debugger', async () => {
  const debuggerApi = {
    onEvent: { addListener: vi.fn() },
    onDetach: { addListener: vi.fn() }
  }
  vi.stubGlobal('chrome', { debugger: debuggerApi })
  await import('./browser-tasks')
  expect(createDebuggerTabs).toHaveBeenCalledWith(debuggerApi, expect.any(Function), {
    find: foreignFramesIn,
    clear: clearForeignFrames,
    ownId: 'a'.repeat(32)
  })
})
