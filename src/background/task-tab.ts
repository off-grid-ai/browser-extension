// The task tab's page, as the worker touches it outside a step: its screen after each step for
// the live view, the banner shown again while a Desktop task is in hand, and which other
// extensions have frames in it when Chrome drops the debugger. A shell: the decisions are
// shared/agent (task-view.ts, capture-guard.ts, foreign-frames.ts).

import browser from 'webextension-polyfill'
import { TASK_TABS_KEY, chatTabFor } from '@shared/agent/task-tabs'
import { exclusive } from '@shared/storage/lock'
import { envelope } from '@shared/messaging/contracts'
import { foreignFrameExtensions, removeForeignFrames } from '@shared/agent/foreign-frames'
import { createFrameLog } from '@shared/agent/frame-log'
import { captureWhileFront } from '@shared/agent/capture-guard'
import { cdpFrameLabel, MAX_FRAME_CHARS } from '@shared/agent/task-view'

// Serialize marker changes so a slow show cannot finish after an end message.
const markerChange = exclusive(globalThis.navigator?.locks)

/** Remove the marker through the same path used by Desktop's detach. */
export async function hideTaskTab(tabId: number): Promise<void> {
  await markerChange(`offgrid.taskMarker:${tabId}`, async () => {
    await browser.tabs
      .sendMessage(tabId, envelope({ type: 'agent.end' }), { frameId: 0 })
      .catch(() => undefined)
  })
}

/** The offered tab and its registered descendants all leave the task's page UI. */
export async function releaseTaskTabs(tabId: number): Promise<void> {
  const saved = (await browser.storage.session.get(TASK_TABS_KEY))[TASK_TABS_KEY]
  const owner = chatTabFor(saved, tabId)
  const tabs = new Set([tabId])
  for (const id of Object.keys(saved ?? {})) {
    if (chatTabFor(saved, Number(id)) === owner) {
      tabs.add(Number(id))
    }
  }
  await Promise.all([...tabs].map(hideTaskTab))
}

export /** Shows the banner on a task tab again, injecting the content script if it never ran there. */
async function showTaskTab(tabId: number): Promise<void> {
  await markerChange(`offgrid.taskMarker:${tabId}`, async () => {
    await browser.scripting
      .executeScript({ target: { tabId, frameIds: [0] }, files: ['content.js'] })
      .catch(() => undefined)
    await browser.tabs
      .sendMessage(tabId, envelope({ type: 'agent.show' }), { frameId: 0 })
      .catch(() => undefined)
  })
}

export /**
 * Other extensions' frames in the tab, by extension id (foreign-frames.ts). The top page first:
 * a scan of every frame fails outright when Chrome will not let us into one of them, and a
 * foreign extension's frame is exactly such a frame. Then every frame we can enter, one by one.
 */
async function foreignFramesIn(tabId: number): Promise<readonly string[]> {
  const scan = async (target: {
    tabId: number
    frameIds?: number[]
    allFrames?: boolean
  }): Promise<string[]> => {
    const results = await browser.scripting
      .executeScript({ target, func: foreignFrameExtensions, args: [browser.runtime.id] })
      .catch(() => [])
    return results.flatMap((r) => (Array.isArray(r.result) ? (r.result as string[]) : []))
  }
  const found = await Promise.all([
    scan({ tabId, frameIds: [0] }),
    scan({ tabId, allFrames: true })
  ])
  return [...new Set(found.flat())]
}

/**
 * Removes other extensions' frames from the tab so Chrome lets the debugger attach
 * (foreign-frames.ts removeForeignFrames). The top page first, then every frame Chrome allows.
 */
export async function clearForeignFrames(tabId: number): Promise<number> {
  const run = async (target: {
    tabId: number
    frameIds?: number[]
    allFrames?: boolean
  }): Promise<number> => {
    const results = await browser.scripting
      .executeScript({ target, func: removeForeignFrames, args: [browser.runtime.id] })
      .catch(() => [])
    return results.reduce((sum, r) => sum + (typeof r.result === 'number' ? r.result : 0), 0)
  }
  return (await run({ tabId, frameIds: [0] })) + (await run({ tabId, allFrames: true }))
}

/** Step screens of the tasks the panel handed over, for its Web Use row. Memory only. */
export const frameLog = createFrameLog()

/** JPEG at this quality keeps a step's screen well under MAX_FRAME_CHARS. */
const FRAME_QUALITY = 50

/**
 * The tab's screen after a step, for a watched task only, and only while the tab is the one
 * showing in its window for the whole capture (captureVisibleTab takes whatever is in front, not
 * a tab by id: capture-guard.ts). Best effort.
 */
export async function captureTaskFrame(tabId: number, label: string): Promise<void> {
  if (!frameLog.watching(tabId)) {
    return
  }
  const tab = await browser.tabs.get(tabId).catch(() => null)
  if (!tab?.active || tab.windowId === undefined) {
    return
  }
  const windowId = tab.windowId
  const image = await captureWhileFront({
    front: async () => (await browser.tabs.get(tabId).catch(() => null))?.active === true,
    capture: () =>
      browser.tabs.captureVisibleTab(windowId, { format: 'jpeg', quality: FRAME_QUALITY }),
    watch: (changed) => {
      const activated = (info: browser.Tabs.OnActivatedActiveInfoType): void => {
        if (info.windowId === windowId) {
          changed()
        }
      }
      browser.tabs.onActivated.addListener(activated)
      return () => browser.tabs.onActivated.removeListener(activated)
    }
  })
  if (image && image.length <= MAX_FRAME_CHARS) {
    frameLog.push(tabId, { image, label })
  }
}

/** Wait after a debugger step before its screen: the page reacts, and a burst is one step. */
const SETTLE_AFTER_STEP_MS = 500
const pending = new Map<number, ReturnType<typeof setTimeout>>()

/** After a debugger command that acts on the page, its screen once the page has settled. */
export function afterDebuggerCommand(tabId: number, method: string, params: unknown): void {
  const label = cdpFrameLabel(method, params)
  if (!label || !frameLog.watching(tabId)) {
    return
  }
  clearTimeout(pending.get(tabId))
  pending.set(
    tabId,
    setTimeout(() => {
      pending.delete(tabId)
      void captureTaskFrame(tabId, label)
    }, SETTLE_AFTER_STEP_MS)
  )
}
