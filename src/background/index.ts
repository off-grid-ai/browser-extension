// Background service worker — the ONLY component that touches the network.
//
// Deliberately a SHELL: it wires browser.* events to logic that lives in src/shared/**.
// Excluded from coverage in vitest.config.ts and covered by the Playwright e2e instead.
// If a decision appears here, it belongs in shared/ with a unit test. The one thing this
// file is allowed to own is browser-API sequencing, because that is all it does.

import browser from 'webextension-polyfill'
import { GatewayClient } from '@shared/gateway/client'
import { envelope, parseRequest } from '@shared/messaging/contracts'
import { CHAT_PORT, parseCommand, portFrame, type ChatEvent } from '@shared/messaging/port'
import { buildMessages, type ChatTurn } from '@shared/chat/prompt'
import { fetchTransport } from './transport'
import { capturePage, extractActiveTabText } from './tab-access'

const client = new GatewayClient(fetchTransport)

// One in-flight generation per port. The panel is a single conversation surface, so a
// second start on the same port supersedes the first rather than interleaving into it.
const inFlight = new WeakMap<browser.Runtime.Port, AbortController>()

// Conversation history, per port. Lives here rather than in the panel because the MV3
// worker outlives a panel repaint but NOT a browser restart — which is the correct
// lifetime for a chat that should not resurrect itself days later.
const histories = new WeakMap<browser.Runtime.Port, ChatTurn[]>()

browser.runtime.onMessage.addListener(async (raw: unknown) => {
  const req = parseRequest(raw)
  if (!req) {
    return undefined
  }

  if (req.type === 'probe' || req.type === 'listModels') {
    return envelope(await client.probe())
  }

  if (req.type === 'pageText') {
    return envelope(await extractActiveTabText())
  }

  if (req.type === 'capture') {
    return envelope(await capturePage())
  }

  return undefined
})

browser.runtime.onConnect.addListener((port) => {
  // Reject any port we did not define. An unrecognized name is either a bug or another
  // extension probing us.
  if (port.name !== CHAT_PORT) {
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
    void run({ port, command, controller, send })
  })

  port.onDisconnect.addListener(() => {
    // The whole reason chat uses a port: when the panel closes we learn about it and stop
    // generating, instead of streaming tokens into a surface nobody is watching.
    inFlight.get(port)?.abort()
    inFlight.delete(port)
    histories.delete(port)
  })
})

interface RunContext {
  readonly port: browser.Runtime.Port
  readonly command: Extract<ReturnType<typeof parseCommand>, { type: 'start' }>
  readonly controller: AbortController
  readonly send: (event: ChatEvent) => void
}

async function run({ port, command, controller, send }: RunContext): Promise<void> {
  const history = histories.get(port) ?? []

  const page =
    command.pageText === undefined
      ? undefined
      : { title: '', url: '', text: command.pageText, truncated: false }

  send({
    type: 'accepted',
    usedPageText: Boolean(command.pageText),
    usedImage: command.imageDataUrl !== undefined
  })

  const messages = buildMessages({
    prompt: command.prompt,
    history,
    ...(page ? { page } : {})
  })

  let assistant = ''
  const stream = client.chat(
    {
      model: command.model,
      messages,
      ...(command.imageDataUrl === undefined ? {} : { imageDataUrl: command.imageDataUrl })
    },
    controller.signal
  )

  let next = await stream.next()
  while (!next.done) {
    assistant += next.value.content
    send({ type: 'delta', content: next.value.content, reasoning: next.value.reasoning })
    next = await stream.next()
  }

  const failure = next.value
  if (failure) {
    send({ type: 'error', kind: failure.kind, message: failure.message })
  } else {
    send({ type: 'done' })
  }

  // Record the turn even on a partial failure: the user can see the partial reply, so a
  // follow-up question that refers to it must not hit a history where it never existed.
  if (assistant.length > 0 || !failure) {
    histories.set(port, [
      ...history,
      { role: 'user', content: command.prompt },
      { role: 'assistant', content: assistant }
    ])
  }

  if (inFlight.get(port) === controller) {
    inFlight.delete(port)
  }
}

// NOTE on opening the panel: there is deliberately no action.onClicked handler here.
// The manifest sets action.default_popup, and a popup takes precedence — onClicked never
// fires when one is declared, so a handler here would be dead code that looks live.
//
// The panel is opened from the popup instead (src/popup/App.tsx), calling sidePanel.open()
// directly inside the click handler. That is not a stylistic choice: sidePanel.open()
// requires a user-gesture context, and a runtime.sendMessage round-trip through this worker
// loses it. The same click also confers activeTab for the tab, which is what makes the
// panel's later page-text and capture requests work despite Chromium bug 40916430
// (activeTab does not reliably confer from inside a side panel).
