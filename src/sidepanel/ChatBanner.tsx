// The one notice above the composer: queued messages held by a failure first, then the latest
// notice, then the gateway's problem, then the one-time ask to let desktop web tasks use this
// browser. Rendered whenever there is one, before the first message too.

import { Banner, type Notice } from './Banner'
import { queueNeedsAction, type QueueHold } from './chat-queue'

export function ChatBanner(props: {
  readonly chat: {
    readonly queueHold?: QueueHold
    readonly queue: readonly unknown[]
    queueSignal(signal: 'resume'): void
  }
  readonly notice: Notice | null
  readonly onDismiss: () => void
  readonly gateway: { readonly problem: string | null; refresh(): void }
  readonly ask?: { readonly notice: Notice; dismiss(): void } | null
}) {
  const { chat, gateway } = props
  if (queueNeedsAction(chat)) {
    return (
      <Banner
        plain
        notice={{
          text: 'Desktop is not reachable. Your queued messages are kept.',
          action: {
            label: 'Send queued',
            run: () => {
              chat.queueSignal('resume')
              gateway.refresh()
            }
          }
        }}
      />
    )
  }
  if (props.notice) {
    return <Banner notice={props.notice} onDismiss={props.onDismiss} />
  }
  if (gateway.problem) {
    return <Banner notice={{ text: gateway.problem }} onDismiss={gateway.refresh} />
  }
  return props.ask ? <Banner notice={props.ask.notice} onDismiss={props.ask.dismiss} /> : null
}
