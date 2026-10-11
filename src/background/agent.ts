import { runAddresses } from '@shared/desktop/run-addresses'
import { exclusive } from '@shared/storage/lock'
import { DesktopRequestError } from '@shared/desktop/link'
import { desktopTabId } from '@shared/messaging/desktop-tab'
// The browser offers its tab and displays Desktop events. Desktop owns the model and tools.
import browser from 'webextension-polyfill'
import { parseEvent, portFrame, type ChatCommand, type ChatEvent } from '@shared/messaging/port'
import type { ChatRead } from '@shared/bridge/chat'
import { desktop } from './desktop'
import { holdLinkFor, tabOffer } from './browser-tasks'
import { frameLog, showTaskTab, releaseTaskTabs } from './task-tab'
import type { OfferHandle } from '@shared/bridge/start-tab'
import {
  taskTabShowDue,
  taskTabReleaseDue,
  type TaskControlIntent,
  type TaskStatus
} from '@shared/agent/task-view'

type Start = Extract<ChatCommand, { type: 'start' }>
type Send = (event: ChatEvent) => void
const addresses = runAddresses(browser.storage.session, exclusive(navigator.locks))
/** The Desktop run each panel connection is watching, so its task controls reach that run. */
const watching = new WeakMap<AbortController, string>()

/** Guidance for the task of the run this connection watches; Desktop's answer goes back. */
export async function guideRun(
  controller: AbortController | undefined,
  text: string,
  send: Send
): Promise<void> {
  const runId = controller ? watching.get(controller) : undefined
  const result = runId
    ? await desktop
        .guideChat(runId, text)
        .catch(() => ({ accepted: false, reason: 'Desktop did not answer.' }))
    : { accepted: false, reason: 'No task is running in this chat.' }
  send({ type: 'taskGuidance', result })
}

/** Pause, Continue, Resume or Take Over the task of the run this connection watches. */
export async function controlRun(
  controller: AbortController | undefined,
  intent: TaskControlIntent
): Promise<boolean> {
  const runId = controller ? watching.get(controller) : undefined
  return runId ? desktop.controlChat(runId, intent).catch(() => false) : false
}

interface TaskMarker {
  status: TaskStatus
  at: number
  released: boolean
}

/** Terminal task events release the page even when Desktop sends no detach command. */
async function relayTaskEvents(
  events: readonly unknown[],
  shown: TaskMarker,
  view: { send: Send; offer: OfferHandle | null; tabId: number | undefined }
): Promise<void> {
  const { send, offer, tabId } = view
  for (const raw of events) {
    const frame = raw as { type?: string; taskId?: string }
    if (frame.type === 'taskLink' && frame.taskId) {
      offer?.bind(frame.taskId)
      shown.released = false
    }
    const event = parseEvent(portFrame(raw))
    if (event?.type === 'task') {
      shown.status = event.task.status
      if (taskTabReleaseDue(shown.status)) {
        shown.released = true
        offer?.release()
        if (tabId !== undefined) await releaseTaskTabs(tabId)
      }
    }
    if (event) send(event)
  }
}

async function observe(
  snapshot: ChatRead,
  controller: AbortController,
  view: { send: Send; offer: OfferHandle | null }
): Promise<void> {
  const { send, offer } = view
  const runId = snapshot.runId
  watching.set(controller, runId)
  const stop = () => {
    void desktop.stopChat(runId).catch(() => false)
  }
  controller.signal.addEventListener('abort', stop, { once: true })
  if (controller.signal.aborted) stop()
  const tabId = snapshot.tabId
  // Keeps the tab's banner up while the task is in hand (task-view.ts taskTabShowDue).
  const shown = { status: 'done' as TaskStatus, at: 0, released: false }
  try {
    let current = snapshot
    while (true) {
      await relayTaskEvents(current.events, shown, { send, offer, tabId })
      if (
        !shown.released &&
        tabId !== undefined &&
        taskTabShowDue(shown.status, shown.at, Date.now())
      ) {
        shown.at = Date.now()
        await showTaskTab(tabId)
      }
      if (tabId !== undefined)
        for (const frame of frameLog.take(tabId)) send({ type: 'taskFrame', frame })
      if (current.done) break
      await new Promise((resolve) => setTimeout(resolve, 300))
      current = await desktop.readChat(runId, current.cursor)
    }
    await addresses.replace(snapshot.conversationId, runId)
  } finally {
    controller.signal.removeEventListener('abort', stop)
  }
}

export async function runDesktopChat(
  command: Start,
  controller: AbortController,
  send: Send
): Promise<void> {
  const runId = command.runId ?? crypto.randomUUID()
  const conversationId = command.conversationId ?? crypto.randomUUID()
  const tabId = desktopTabId(command.mode, command.tabId)
  let previous: string | undefined
  let accepted = false
  let offer: OfferHandle | null = null
  if (tabId !== undefined) {
    offer = tabOffer.offer(tabId)
    frameLog.watch(tabId)
  }
  try {
    // Remember only the run's address. The transcript and run state are in Desktop.
    previous = await addresses.set(conversationId, runId)
    await holdLinkFor(async () => {
      const read = await desktop.startChat({
        runId,
        conversationId,
        prompt: command.prompt,
        mode: command.mode ?? 'chat',
        branch: command.branch,
        history: command.history ? [...command.history] : undefined,
        pageText: command.pageText,
        imageDataUrl: command.imageDataUrl,
        ...(tabId === undefined ? {} : { tabId })
      })
      accepted = true
      if (read.conversationId !== conversationId)
        await addresses.replace(conversationId, runId, previous)
      await addresses.set(read.conversationId, runId)
      send({ type: 'identity', conversationId: read.conversationId })
      await observe(read, controller, { send, offer })
    })
  } catch (error) {
    if (!accepted && error instanceof DesktopRequestError)
      await addresses.replace(conversationId, runId, previous)
    send({
      type: 'error',
      kind: 'desktop',
      message: error instanceof Error ? error.message : 'Desktop could not complete the request.'
    })
  } finally {
    offer?.release()
    if (tabId !== undefined) frameLog.unwatch(tabId)
  }
}

export async function resumeDesktopChat(
  conversationId: string,
  controller: AbortController,
  send: Send
): Promise<void> {
  const runId = await addresses.read(conversationId)
  if (typeof runId !== 'string') return
  let offer: OfferHandle | null = null
  let tabId: number | undefined
  try {
    const read = await desktop.readChat(runId, 0)
    if (!read.done && read.tabId !== undefined) {
      const tab = await browser.tabs.get(read.tabId).catch(() => null)
      if (tab?.id !== undefined) {
        tabId = tab.id
        offer = tabOffer.offer(tabId)
        frameLog.watch(tabId)
      }
    }
    send({
      type: 'resume',
      conversationId: read.conversationId,
      prompt: read.prompt ?? '',
      history: read.history ?? []
    })
    await holdLinkFor(() => observe(read, controller, { send, offer }))
  } catch (error) {
    send({
      type: 'error',
      kind: 'desktop',
      message:
        error instanceof Error
          ? error.message
          : 'Desktop is not available. Open the chat again to reconnect.'
    })
  } finally {
    offer?.release()
    if (tabId !== undefined) frameLog.unwatch(tabId)
  }
}
