import { beforeEach, describe, expect, it, vi } from 'vitest'
import { foreignFrameExtensions, removeForeignFrames } from '@shared/agent/foreign-frames'
import {
  clearForeignFrames,
  foreignFramesIn,
  showTaskTab,
  hideTaskTab,
  releaseTaskTabs
} from './task-tab'

const api = vi.hoisted(() => ({
  executeScript: vi.fn(),
  sendMessage: vi.fn(),
  get: vi.fn(),
  ownId: 'a'.repeat(32)
}))

vi.mock('webextension-polyfill', () => ({
  default: {
    runtime: { id: api.ownId },
    tabs: { sendMessage: api.sendMessage },
    storage: { session: { get: api.get } },
    scripting: { executeScript: api.executeScript }
  }
}))

beforeEach(() => {
  api.executeScript.mockReset()
  api.sendMessage.mockReset().mockResolvedValue(undefined)
  api.get.mockReset()
})

describe('foreign frame browser calls', () => {
  it('scans the top page and all frames with the shared function and our id', async () => {
    api.executeScript
      .mockResolvedValueOnce([{ result: ['other'] }])
      .mockResolvedValueOnce([{ result: ['other', 'second'] }, {}])
    expect(await foreignFramesIn(7)).toEqual(['other', 'second'])
    expect(api.executeScript.mock.calls).toEqual([
      [{ target: { tabId: 7, frameIds: [0] }, func: foreignFrameExtensions, args: [api.ownId] }],
      [{ target: { tabId: 7, allFrames: true }, func: foreignFrameExtensions, args: [api.ownId] }]
    ])
  })

  it.each([0, 1])('keeps scan results when call %i fails', async (failed) => {
    api.executeScript.mockImplementation(({ target }) =>
      Boolean(target.allFrames) === Boolean(failed)
        ? Promise.reject(new Error('Cannot access frame'))
        : Promise.resolve([{ result: ['other'] }])
    )
    expect(await foreignFramesIn(7)).toEqual(['other'])
  })

  it('returns no ids if neither scan is accessible', async () => {
    api.executeScript.mockRejectedValue(new Error('Tab closed'))
    expect(await foreignFramesIn(7)).toEqual([])
  })

  it('clears the top page before all frames, using the shared function and our id', async () => {
    let finishTop!: (value: unknown) => void
    api.executeScript
      .mockImplementationOnce(() => new Promise((resolve) => (finishTop = resolve)))
      .mockResolvedValueOnce([{ result: 3 }, {}])
    const clearing = clearForeignFrames(7)
    expect(api.executeScript).toHaveBeenCalledTimes(1)
    finishTop([{ result: 2 }])
    expect(await clearing).toBe(5)
    expect(api.executeScript.mock.calls).toEqual([
      [{ target: { tabId: 7, frameIds: [0] }, func: removeForeignFrames, args: [api.ownId] }],
      [{ target: { tabId: 7, allFrames: true }, func: removeForeignFrames, args: [api.ownId] }]
    ])
  })

  it.each([0, 1])('keeps removal counts when call %i fails', async (failed) => {
    api.executeScript.mockImplementation(({ target }) =>
      Boolean(target.allFrames) === Boolean(failed)
        ? Promise.reject(new Error('Cannot access frame'))
        : Promise.resolve([{ result: 2 }])
    )
    expect(await clearForeignFrames(7)).toBe(2)
  })

  it('returns zero if neither clear call is accessible', async () => {
    api.executeScript.mockRejectedValue(new Error('Tab closed'))
    expect(await clearForeignFrames(7)).toBe(0)
  })
})

describe('task page marker release', () => {
  it('ends the offered tab and its children without touching another chat', async () => {
    api.get.mockResolvedValue({ 'offgrid.taskTabs.v1': { '7': 7, '8': 7, '9': 7, '10': 10 } })
    await releaseTaskTabs(7)
    expect(api.sendMessage.mock.calls).toEqual(
      [7, 8, 9].map((tabId) => [
        tabId,
        expect.objectContaining({ payload: { type: 'agent.end' } }),
        { frameId: 0 }
      ])
    )
    expect(api.executeScript).not.toHaveBeenCalled()
  })

  it('ends an offered tab that was never registered, even if its page closed', async () => {
    api.get.mockResolvedValue({})
    api.sendMessage.mockRejectedValue(new Error('Tab closed'))
    await expect(releaseTaskTabs(7)).resolves.toBeUndefined()
  })

  it('orders end after an unfinished show so the pointer cannot return', async () => {
    let finishShow!: () => void
    api.executeScript.mockImplementationOnce(
      () => new Promise<void>((resolve) => (finishShow = resolve))
    )
    const showing = showTaskTab(7)
    await vi.waitFor(() => expect(api.executeScript).toHaveBeenCalledTimes(1))
    const hiding = hideTaskTab(7)
    finishShow()
    await Promise.all([showing, hiding])
    expect(api.sendMessage.mock.calls.map((call) => call[1].payload.type)).toEqual([
      'agent.show',
      'agent.end'
    ])
  })
})
