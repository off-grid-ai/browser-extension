// Messages written while a reply runs, above the composer: each can go now (the reply stops
// and it is sent on its own) or be removed. What is left goes together when the reply ends.
//
// Each joins the stack with a rise, leaves by folding away, and its neighbours close the gap.

import { AnimatePresence, motion } from 'motion/react'
import { KeyReturn, Trash } from '@phosphor-icons/react'
import type { Queued } from './composer-keys'
import { IconButton } from './IconButton'
import { EASE, SPRING } from './chat-motion'

/** Stable keys: the text and which repeat of it, so removing one does not re-key the rest. */
function keysFor(queue: readonly Queued[]): string[] {
  const seen = new Map<string, number>()
  return queue.map((q) => {
    const n = (seen.get(q.text) ?? 0) + 1
    seen.set(q.text, n)
    return `${n}:${q.text}`
  })
}

export function QueuedMessages(props: {
  readonly queue: readonly Queued[]
  readonly sendNowKeys: string
  readonly onSendNow: (index: number) => void
  readonly onRemove: (index: number) => void
}) {
  const keys = keysFor(props.queue)
  return (
    <AnimatePresence initial={false}>
      {props.queue.length > 0 && (
        <motion.ol
          key="queue"
          aria-label="Queued messages"
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          exit={{ opacity: 0, height: 0 }}
          transition={{ duration: 0.3, ease: EASE }}
          className="flex flex-col gap-1 overflow-hidden pb-1.5"
        >
          <AnimatePresence initial={false}>
            {props.queue.map((q, i) => (
              <motion.li
                key={keys[i]}
                layout
                initial={{ opacity: 0, y: 10, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, x: 24, transition: { duration: 0.2, ease: EASE } }}
                transition={SPRING}
                className="flex items-center gap-1 rounded-md border border-border bg-surface-light py-0.5 pl-2.5 pr-0.5 backdrop-blur-sm"
              >
                <span className="min-w-0 flex-1 truncate text-meta text-text-secondary">
                  {q.text}
                </span>
                <IconButton
                  label={`Send now (${props.sendNowKeys})`}
                  onClick={() => props.onSendNow(i)}
                >
                  <KeyReturn size={14} />
                </IconButton>
                <IconButton label="Remove from queue" onClick={() => props.onRemove(i)}>
                  <Trash size={14} />
                </IconButton>
              </motion.li>
            ))}
          </AnimatePresence>
        </motion.ol>
      )}
    </AnimatePresence>
  )
}
