// Browser API calls only. Frame decisions and result aggregation live in shared/agent.
import browser from 'webextension-polyfill'
import {
  foreignFrameCount,
  foreignFrameExtensions,
  foreignFrameIds,
  removeForeignFrames
} from '@shared/agent/foreign-frames'

type FrameTarget = { tabId: number; frameIds?: number[]; allFrames?: boolean }

async function scan(target: FrameTarget) {
  return browser.scripting
    .executeScript({ target, func: foreignFrameExtensions, args: [browser.runtime.id] })
    .catch(() => [])
}

/** Scan the top page separately so an inaccessible extension frame cannot hide its results. */
export async function foreignFramesIn(tabId: number): Promise<readonly string[]> {
  const results = await Promise.all([
    scan({ tabId, frameIds: [0] }),
    scan({ tabId, allFrames: true })
  ])
  return foreignFrameIds(results.flat())
}

async function clear(target: FrameTarget) {
  return browser.scripting
    .executeScript({ target, func: removeForeignFrames, args: [browser.runtime.id] })
    .catch(() => [])
}

/** Clear the top page first, then the accessible frames, without counting removals twice. */
export async function clearForeignFrames(tabId: number): Promise<number> {
  const top = await clear({ tabId, frameIds: [0] })
  const frames = await clear({ tabId, allFrames: true })
  return foreignFrameCount([...top, ...frames])
}
