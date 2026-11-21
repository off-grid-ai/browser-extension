// The one notice above the composer: queued messages held by a failure first, then the latest
// notice, then a right-click prompt that waits, then the gateway's problem (with Retry; left to
// the empty chat's own "Start Off Grid AI Desktop" block when that shows), then the one-time ask to let desktop web tasks use this
// browser. Rendered whenever there is one, before the first message too.

import { Banner, type Notice } from './Banner'
import { queueNeedsAction, type QueueHold } from './chat-queue'
import type { CatalogKind } from '@shared/capabilities'
import type { Features } from '@shared/features'
import type { TextModelChoices } from '@shared/gateway/model-cards'
import { panelReadiness } from '@shared/readiness'

export function ChatBanner(props: {
  readonly chat: {
    readonly queueHold?: QueueHold
    readonly queue: readonly unknown[]
    queueSignal(signal: 'resume'): void
  }
  readonly notice: Notice | null
  readonly onDismiss: () => void
  readonly gateway: {
    readonly problem: string | null
    readonly failure?: string | null
    refresh(): void
    readonly state?: 'checking' | 'up' | 'down'
    readonly features?: Features
    readonly choices?: TextModelChoices | null
  }
  /** A right-click prompt held until it can be sent, with why and the step. */
  readonly pending?: { readonly notice: Notice; dismiss(): void } | null
  /** The empty chat already shows the desktop-away block: no second notice for it. */
  readonly awayShown?: boolean
  readonly ask?: { readonly notice: Notice; dismiss(): void } | null
  /** Opens Models on a tab: the step when the desktop is up and has no chat model chosen. */
  readonly onOpenModels?: (kind: CatalogKind) => void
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
  if (props.pending) {
    return <Banner notice={props.pending.notice} onDismiss={props.pending.dismiss} />
  }
  if (gateway.problem && !props.awayShown) {
    // No model is fixed in this panel's Models screen; anything else tries again.
    const open = props.onOpenModels
    const step =
      gateway.failure === 'no-model-active' && open
        ? { label: 'Choose model', run: () => open('text') }
        : { label: 'Retry', run: () => gateway.refresh() }
    return <Banner notice={{ text: gateway.problem, action: step }} />
  }
  const needs = chatNeeds(gateway, props.onOpenModels)
  if (needs) {
    return <Banner plain notice={needs} />
  }
  return props.ask ? <Banner notice={props.ask.notice} onDismiss={props.ask.dismiss} /> : null
}

/** With the desktop up and no chat model, Send is off: the line that says why, and the step. */
function chatNeeds(
  gateway: Parameters<typeof ChatBanner>[0]['gateway'],
  open: ((kind: CatalogKind) => void) | undefined
): Notice | null {
  if (gateway.state !== 'up' || !gateway.features || !open) {
    return null
  }
  const have = gateway.choices
  const canChoose = Boolean(have && have.onDevice.length + have.remote.length > 0)
  const { ready, line, step } = panelReadiness('chat', gateway.features, canChoose)
  return ready || !step
    ? null
    : { text: line, action: { label: step.label, run: () => open(step.tab) } }
}
