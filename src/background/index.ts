// Background service worker — the ONLY component that touches the network.
//
// Deliberately a SHELL: it wires browser.* events to logic that lives in src/shared/**.
// Excluded from coverage in vitest.config.ts and covered by the Playwright e2e instead.
// If a decision appears here, it belongs in shared/ with a unit test. The one thing this
// file is allowed to own is browser-API sequencing, because that is all it does.

import type { GenerationMetrics } from '@shared/gateway/sse'
import browser from 'webextension-polyfill'
import { envelope, parseRequest } from '@shared/messaging/contracts'
import { isExtensionPage, isPageFrame } from '@shared/messaging/sender'
import { parseInlineRequest } from '@shared/inline/contracts'
import { CHAT_PORT, parseCommand, portFrame, type ChatEvent } from '@shared/messaging/port'
import { buildMessages, type ChatTurn } from '@shared/chat/prompt'
import { requestOptions } from '@shared/gateway/text-settings'
import { gateway as client, handleRequest, media, settings } from './requests'
import { reencode } from './tab-access'
import { keepAliveWhile } from '@shared/messaging/keep-alive'
import { registerWorkingTabs, runAgentMode } from './agent'
import { registerShortcuts } from './shortcuts'
import { registerToolbarClick } from './action'
import { handleInline } from './inline'
import { registerInlineVault } from './inline-register'
import { registerBrowserTasks } from './browser-tasks'

registerShortcuts()
registerToolbarClick()
registerInlineVault()
registerBrowserTasks()
registerWorkingTabs()

// One in-flight generation per port. The panel is a single conversation surface, so a
// second start on the same port supersedes the first rather than interleaving into it.
const inFlight = new WeakMap<browser.Runtime.Port, AbortController>()

// NOTE: there is deliberately NO conversation history here.
//
// It used to live in a WeakMap keyed by port, and that was a real bug: an MV3 service worker
// is terminated on idle, so the map was gone by the next message and the model answered
// every question with no context. The panel replays the transcript on each request instead
// (see ChatCommand.history). This worker is stateless, which is the only design that
// survives its own lifecycle.

const fromOurPages = (sender: browser.Runtime.MessageSender | undefined) =>
  sender !== undefined && isExtensionPage(sender, browser.runtime.id, browser.runtime.getURL(''))

browser.runtime.onMessage.addListener(
  async (raw: unknown, sender: browser.Runtime.MessageSender) => {
    // A page's frame (our content script) may ask only for the in-field vault.
    if (isPageFrame(sender, browser.runtime.id)) {
      const inline = parseInlineRequest(raw)
      return inline ? envelope(await handleInline(inline, sender)) : undefined
    }
    const req = fromOurPages(sender) ? parseRequest(raw) : null
    if (!req) {
      return undefined
    }

    return envelope(await handleRequest(req))
  }
)

browser.runtime.onConnect.addListener((port) => {
  // Reject any port we did not define. An unrecognized name is either a bug or another
  // extension probing us.
  if (port.name !== CHAT_PORT || !fromOurPages(port.sender)) {
    port.disconnect()
    return
  }

  const send = (event: ChatEvent): void => {
    try {
      port.postMessage(portFrame(event))
    } catch {
      // The panel closed between our check and this post. Nothing to recover.
    }
  }

  port.onMessage.addListener((raw: unknown) => {
    const command = parseCommand(raw)
    if (!command) {
      return
    }

    if (command.type === 'cancel') {
      inFlight.get(port)?.abort()
      return
    }

    inFlight.get(port)?.abort()
    const controller = new AbortController()
    inFlight.set(port, controller)
    void run({ command, controller, send })
  })

  port.onDisconnect.addListener(() => {
    // The whole reason chat uses a port: when the panel closes we learn about it and stop
    // generating, instead of streaming tokens into a surface nobody is watching.
    inFlight.get(port)?.abort()
    inFlight.delete(port)
  })
})

interface RunContext {
  readonly command: Extract<ReturnType<typeof parseCommand>, { type: 'start' }>
  readonly controller: AbortController
  readonly send: (event: ChatEvent) => void
}

/**
 * Generate an image for the open turn.
 *
 * Re-encoded to JPEG before it reaches the panel: a diffusion PNG is 1-2 MB, and the panel
 * stores it with the chat. The JPEG is a fraction of that at no visible cost.
 */
async function runImage({ command, controller, send }: RunContext): Promise<void> {
  send({ type: 'accepted', usedPageText: false, usedImage: false })
  const result = await media.generateImage(command.prompt, controller.signal)
  if (!result.ok) {
    send({ type: 'error', kind: result.error.kind, message: result.error.message })
    return
  }
  const jpeg = await reencode(result.value, 1, 0.88)
  send({ type: 'image', dataUrl: jpeg ?? result.value })
  send({ type: 'done' })
}

/** Every run keeps the worker alive while it is in flight (shared/messaging/keep-alive.ts). */
function run(context: RunContext): Promise<void> {
  return keepAliveWhile(
    {
      tick: () => void browser.runtime.getPlatformInfo().catch(() => undefined),
      every: (ms, fn) => {
        const id = setInterval(fn, ms)
        return () => clearInterval(id)
      }
    },
    () => runMode(context)
  )
}

async function runMode(context: RunContext): Promise<void> {
  if (context.command.mode === 'image') {
    return runImage(context)
  }
  if (context.command.mode === 'agent') {
    return runAgentMode(context.command, context.controller, context.send)
  }
  return runChat(context)
}

async function runChat({ command, controller, send }: RunContext): Promise<void> {
  const history: ChatTurn[] = (command.history ?? []).map((t) => ({
    role: t.role,
    content: t.content
  }))

  const page =
    command.pageText === undefined
      ? undefined
      : { title: '', url: '', text: command.pageText, truncated: false }

  send({
    type: 'accepted',
    usedPageText: Boolean(command.pageText),
    usedImage: command.imageDataUrl !== undefined
  })

  // The desktop's Text settings, read per request so a change there applies to the next
  // message. Unreachable settings fall back to the model's defaults, never block the chat.
  const read = await settings.get().catch(() => null)
  const llm = read?.ok ? read.value : null
  const messages = buildMessages({
    prompt: command.prompt,
    history,
    ...(page ? { page } : {}),
    ...(llm?.systemPrompt ? { userSystemPrompt: llm.systemPrompt } : {})
  })

  const stream = client.chat(
    {
      model: command.model,
      messages,
      ...(llm ? { options: requestOptions(llm, undefined) } : {}),
      ...(command.imageDataUrl === undefined ? {} : { imageDataUrl: command.imageDataUrl })
    },
    controller.signal
  )

  // No accumulation here: the panel owns the transcript (see ChatCommand.history), so the
  // worker just relays. Keeping a copy would be a second source of truth that MV3 discards
  // on idle anyway.
  let next = await stream.next()
  let metrics: GenerationMetrics | undefined
  while (!next.done) {
    metrics = next.value.metrics ? { ...metrics, ...next.value.metrics } : metrics
    send({ type: 'delta', content: next.value.content, reasoning: next.value.reasoning })
    next = await stream.next()
  }

  const failure = next.value
  if (failure) {
    send({ type: 'error', kind: failure.kind, message: failure.message })
  } else {
    send(metrics ? { type: 'done', metrics } : { type: 'done' })
  }
}
