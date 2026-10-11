import { beforeEach, describe, expect, it, vi } from 'vitest'
import { foreignFrameExtensions, removeForeignFrames } from '@shared/agent/foreign-frames'
import { clearForeignFrames, foreignFramesIn } from './task-tab'

const api = vi.hoisted(() => ({
  executeScript: vi.fn(),
  ownId: 'a'.repeat(32)
}))

vi.mock('webextension-polyfill', () => ({
  default: {
    runtime: { id: api.ownId },
    scripting: { executeScript: api.executeScript }
  }
}))

beforeEach(() => {
  api.executeScript.mockReset()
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
