// After an Agent run, one next step to offer as the composer's placeholder.

import browser from 'webextension-polyfill'
import { AgentGateway } from '@shared/gateway/agent'
import type { AgentResult } from '@shared/agent/run'
import { cleanSuggestion, suggestionMessages } from '@shared/agent/next-action'
import type { ChatCommand, ChatEvent } from '@shared/messaging/port'
import { fetchTransport } from './transport'

const agentGateway = new AgentGateway(fetchTransport)

type Start = Extract<ChatCommand, { type: 'start' }>
type Send = (event: ChatEvent) => void

/**
 * After a run, one next step to offer as the composer's placeholder. Best effort and quiet: a
 * slow or odd reply offers nothing. Text only, so it never acts.
 */
export async function suggestNext(
  command: Start,
  ran: { result: AgentResult; tab: browser.Tabs.Tab | null },
  send: Send
): Promise<void> {
  if (!ran.result.ok) {
    return
  }
  const tab = ran.tab?.id ? await browser.tabs.get(ran.tab.id).catch(() => null) : null
  const reply = await agentGateway
    .complete(
      command.model,
      suggestionMessages({
        asked: command.prompt,
        answer: ran.result.answer,
        ...(tab?.title ? { pageTitle: tab.title } : {})
      }),
      {
        noTools: true,
        sampling: { temperature: 0.3, max_tokens: 40 },
        signal: AbortSignal.timeout(15_000)
      }
    )
    .catch(() => null)
  const text = reply?.ok ? cleanSuggestion(reply.value.content) : null
  if (text) {
    send({ type: 'suggest', text })
  }
}
