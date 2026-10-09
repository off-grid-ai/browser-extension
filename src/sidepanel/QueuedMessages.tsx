// Messages written while a reply runs, above the composer: each can go now (the reply stops
// and it is sent on its own) or be removed. What is left goes together when the reply ends.

import { KeyReturn, Trash } from '@phosphor-icons/react'
import type { Queued } from './composer-keys'
import { IconButton } from './IconButton'

export function QueuedMessages(props: {
  readonly queue: readonly Queued[]
  readonly sendNowKeys: string
  readonly onSendNow: (index: number) => void
  readonly onRemove: (index: number) => void
}) {
  if (props.queue.length === 0) {
    return null
  }
  return (
    <ol aria-label="Queued messages" className="mb-1.5 flex flex-col gap-1">
      {props.queue.map((q, i) => (
        <li
          key={`${i}:${q.text}`}
          className="og-rise flex items-center gap-1 rounded-md bg-surface-light py-0.5 pl-2.5 pr-0.5"
        >
          <span className="min-w-0 flex-1 truncate text-meta text-text-secondary">{q.text}</span>
          <IconButton label={`Send now (${props.sendNowKeys})`} onClick={() => props.onSendNow(i)}>
            <KeyReturn size={14} />
          </IconButton>
          <IconButton label="Remove from queue" onClick={() => props.onRemove(i)}>
            <Trash size={14} />
          </IconButton>
        </li>
      ))}
    </ol>
  )
}
