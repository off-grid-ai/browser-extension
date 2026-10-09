// What a key press in the composer does, and which mode it is in. Pure.
//
// Enter sends; while a reply is running it queues instead, and Cmd+Enter (Ctrl+Enter on
// Windows and Linux) sends now: the running reply stops and what is queued goes at once.

import type { ChatMode } from '@shared/messaging/port'
import type { Support } from '@shared/features'

export type KeyAction = 'none' | 'send' | 'queue' | 'sendNow'

export interface ComposerKey {
  readonly key: string
  readonly shift: boolean
  /** Cmd on a Mac, Ctrl elsewhere: either counts, so no platform check is needed to act. */
  readonly mod: boolean
  readonly composing: boolean
}

export function keyAction(
  k: ComposerKey,
  opts: { readonly enterToSend: boolean; readonly busy: boolean }
): KeyAction {
  if (k.key !== 'Enter' || k.composing) {
    return 'none'
  }
  if (k.mod) {
    return opts.busy ? 'sendNow' : 'send'
  }
  if (k.shift || !opts.enterToSend) {
    return 'none'
  }
  return opts.busy ? 'queue' : 'send'
}

/**
 * Tab in an empty composer takes God's suggested next step, when there is one. Anything else
 * keeps Tab's usual move to the next control.
 */
export function takesSuggestion(
  k: { readonly key: string; readonly shift: boolean; readonly composing: boolean },
  draft: string,
  suggestion: string | null | undefined
): boolean {
  return k.key === 'Tab' && !k.shift && !k.composing && draft.trim() === '' && Boolean(suggestion)
}

/** The send-now chord as the user's keyboard writes it. */
export const sendNowKeys = (platform: string): string =>
  /mac|iphone|ipad/i.test(platform) ? 'Cmd+Enter' : 'Ctrl+Enter'

/** A message written while a reply runs. `now`: the user asked for it to go at once. */
export interface Queued {
  readonly text: string
  readonly now?: boolean
}

/**
 * What goes once the reply ends. A message sent now goes on its own, first; otherwise every
 * queued message goes together as one turn, in the order written. `rest` stays queued.
 */
export function nextToSend(queue: readonly Queued[]): { text: string; rest: Queued[] } | null {
  const urgent = queue.findIndex((q) => q.now)
  if (urgent !== -1) {
    return {
      text: queue[urgent]?.text.trim() ?? '',
      rest: queue.filter((_, i) => i !== urgent)
    }
  }
  const text = queue
    .map((q) => q.text.trim())
    .filter(Boolean)
    .join('\n\n')
  return text ? { text, rest: [] } : null
}

/** What the empty composer says: a running reply's keys first, then the mode's prompt. */
export function composerPlaceholder(p: {
  readonly recording: boolean
  readonly busy: boolean
  readonly mode: 'chat' | 'image' | 'agent'
  readonly sendNowKeys: string
}): string {
  if (p.recording) {
    return 'Listening...'
  }
  if (p.busy) {
    return `Enter to queue, ${p.sendNowKeys} to send now`
  }
  const byMode = {
    chat: 'Ask anything',
    image: 'Describe an image',
    agent: 'What should I do on this page?'
  }
  return byMode[p.mode]
}

/**
 * The composer's mode. Agent by default in a browser extension, once the model is known to
 * call tools; until the user picks, that default follows the model. A pick sticks, but a mode
 * the model cannot serve shows as chat.
 */
export function composerMode(
  chosen: ChatMode | null,
  can: { readonly tools: Support; readonly imageGeneration: boolean }
): ChatMode {
  if (chosen === 'image') {
    return can.imageGeneration ? 'image' : 'chat'
  }
  if (chosen === 'agent' || chosen === null) {
    const agent = chosen === null ? can.tools === 'yes' : can.tools !== 'no'
    return agent ? 'agent' : 'chat'
  }
  return 'chat'
}
