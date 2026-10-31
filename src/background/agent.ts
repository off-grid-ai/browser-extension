import { runDetached } from '@shared/chat/view-action'
import { browserChatError } from '@shared/desktop/chat-capability'
import { promptIndex } from '@shared/desktop/turn-index'
import { runAddresses } from '@shared/desktop/run-addresses'
import { exclusive } from '@shared/storage/lock'
import { runFailure } from '@shared/desktop/run-failure'
import { desktopTabId } from '@shared/messaging/desktop-tab'
// The browser offers its tab and displays Desktop events. Desktop owns the model and tools.
import browser from 'webextension-polyfill'
import { type ChatCommand, type ChatEvent } from '@shared/messaging/port'
import type { ChatRead } from '@shared/bridge/chat'
import { desktop } from './desktop'
import { holdLinkFor, tabOffer } from './browser-tasks'
import { bringTaskTabForward, frameLog, showTaskTab, releaseTaskTabs } from './task-tab'
import type { OfferHandle } from '@shared/bridge/start-tab'
import type { TaskControlIntent } from '@shared/agent/task-view'
import { observeRun } from '@shared/desktop/run-observer'

type Start = Extract<ChatCommand, { type: 'start' }>
type Send = (event: ChatEvent, runId: string) => void
const addresses = runAddresses(browser.storage.session, exclusive(navigator.locks))
/** The Desktop run each panel connection is watching, so its task controls reach that run. */
const watching = new WeakMap<AbortController, string>()
/** The chat's tab of the run each connection watches, for Take Over. */
const watchingTab = new WeakMap<AbortController, number>()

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
  if (runId && !controller?.signal.aborted) {
    send({ type: 'taskGuidance', result }, runId)
  }
}

/** Pause, Continue, Resume or Take Over the task of the run this connection watches. */
export async function controlRun(
  controller: AbortController | undefined,
  intent: TaskControlIntent
): Promise<boolean> {
  const runId = controller ? watching.get(controller) : undefined
  const accepted = runId ? await desktop.controlChat(runId, intent).catch(() => false) : false
  // The task works in the background; Take Over is the person asking to have it in front.
  const chatTab = controller ? watchingTab.get(controller) : undefined
  if (accepted && intent === 'takeover' && chatTab !== undefined) {
    await bringTaskTabForward(chatTab).catch(() => undefined)
  }
  return accepted
}

async function observe(
  snapshot: ChatRead,
  controller: AbortController,
  view: { send: Send; offer: OfferHandle | null }
): Promise<void> {
  watching.set(controller, snapshot.runId)
  const tabId = snapshot.tabId
  if (tabId !== undefined) {
    watchingTab.set(controller, tabId)
  }
  await observeRun(snapshot, controller.signal, {
    read: (id, cursor) => desktop.readChat(id, cursor),
    stop: (id) => desktop.stopChat(id),
    send: view.send,
    wait: () => new Promise((resolve) => setTimeout(resolve, 300)),
    bind: (id) => view.offer?.bind(id),
    release: async () => {
      view.offer?.release()
      if (tabId !== undefined) {
        await releaseTaskTabs(tabId)
      }
    },
    show: async () => {
      if (tabId !== undefined) {
        await showTaskTab(tabId)
      }
    },
    frames: () =>
      tabId === undefined
        ? []
        : frameLog.take(tabId).map((frame) => ({ type: 'taskFrame' as const, frame })),
    complete: () => addresses.replace(snapshot.conversationId, snapshot.runId),
    now: () => Date.now()
  })
}

async function checkBrowserChat(): Promise<void> {
  const error = browserChatError(await desktop.state())
  if (error) {
    throw new Error(error)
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
  try {
    await checkBrowserChat()
    if (tabId !== undefined) {
      offer = tabOffer.offer(tabId)
      frameLog.watch(tabId)
    }
    if (command.branch && command.branchFrom === undefined) {
      throw new Error('This chat changed in Desktop. Open it again before you send.')
    }
    // Remember only the run's address. The transcript and run state are in Desktop.
    previous = await addresses.set(conversationId, runId)
    await holdLinkFor(async () => {
      const read = await desktop.startChat({
        runId,
        conversationId,
        prompt: command.prompt,
        mode: command.mode ?? 'chat',
        branch: command.branch,
        branchFrom: command.branchFrom,
        ...(command.history === undefined ? {} : { history: [...command.history] }),
        page: command.page,
        imageDataUrl: command.imageDataUrl,
        ...(tabId === undefined ? {} : { tabId })
      })
      accepted = true
      if (read.conversationId !== conversationId) {
        await addresses.replace(conversationId, runId, previous)
      }
      await addresses.set(read.conversationId, runId)
      if (!controller.signal.aborted) {
        const indexFields = await indexFor(read, command.branchFrom)
        send(
          {
            type: 'identity',
            conversationId: read.conversationId,
            ...indexFields
          },
          runId
        )
      }
      await observe(read, controller, { send, offer })
    })
  } catch (error) {
    const failure = runFailure(error, { phase: 'start', accepted })
    if (failure.clear) {
      await addresses.replace(conversationId, runId, previous)
    }
    if (!controller.signal.aborted) {
      send(
        {
          type: 'error',
          kind: 'desktop',
          message: failure.message
        },
        runId
      )
    }
  } finally {
    releaseOffer(offer, controller)
    if (tabId !== undefined) {
      frameLog.unwatch(tabId)
    }
  }
}

export async function resumeDesktopChat(
  conversationId: string,
  controller: AbortController,
  send: Send
): Promise<void> {
  const runId = await addresses.read(conversationId)
  if (typeof runId !== 'string') {
    return
  }
  let offer: OfferHandle | null = null
  let tabId: number | undefined
  try {
    await checkBrowserChat()
    const read = await desktop.readChat(runId, 0)
    if (!read.done && read.tabId !== undefined) {
      const tab = await browser.tabs.get(read.tabId).catch(() => null)
      if (tab?.id !== undefined) {
        tabId = tab.id
        offer = tabOffer.offer(tabId)
        frameLog.watch(tabId)
      }
    }
    if (!controller.signal.aborted) {
      const indexFields = await indexFor(read)
      send(
        {
          type: 'resume',
          ...indexFields,
          conversationId: read.conversationId,
          prompt: read.prompt ?? '',
          history: read.history ?? []
        },
        runId
      )
    }
    await holdLinkFor(() => observe(read, controller, { send, offer }))
  } catch (error) {
    const failure = runFailure(error, { phase: 'resume' })
    if (failure.clear) {
      await addresses.replace(conversationId, runId)
    }
    if (!failure.silent && !controller.signal.aborted) {
      send(
        {
          type: 'error',
          kind: 'desktop',
          message: failure.message
        },
        runId
      )
    }
  } finally {
    releaseOffer(offer, controller)
    if (tabId !== undefined) {
      frameLog.unwatch(tabId)
    }
  }
}

async function indexFor(read: ChatRead, branchFrom?: number): Promise<{ promptIndex?: number }> {
  if (branchFrom !== undefined) {
    return { promptIndex: branchFrom }
  }
  if (read.history === undefined) {
    return {}
  }
  const bounded = promptIndex(read)
  if (bounded !== undefined) {
    return { promptIndex: bounded }
  }
  const turns = (await desktop.listConversations().catch(() => [])).find(
    (c) => c.id === read.conversationId
  )?.turns
  const index = promptIndex(read, turns)
  return index === undefined ? {} : { promptIndex: index }
}

function releaseOffer(offer: OfferHandle | null, controller: AbortController): void {
  if (!runDetached(controller.signal)) {
    offer?.release()
  }
}
