// One user turn in the transcript: what was asked, right-aligned as plain text (no bubble), its
// page or screenshot context, and its actions. Edit opens in place, as the desktop does.

import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Browser, Camera } from '@phosphor-icons/react'
import type { Message } from './useChat'
import { MessageActions, type MessageActionHandlers } from './MessageActions'
import { arrive, EASE, PRESS, RISE } from './chat-motion'

export function UserTurn(props: {
  message: Message
  askAgain?: (text: string) => void
  waiting: boolean
  delay: number
}) {
  const { message, askAgain } = props
  const [editing, setEditing] = useState(false)
  const handlers: MessageActionHandlers = askAgain
    ? {
        onResend: (text) => askAgain(text),
        onEdit: () => setEditing(true),
        waiting: props.waiting
      }
    : {}
  return (
    <motion.li
      {...arrive('user', props.delay)}
      className="group/turn flex flex-col items-end gap-1"
    >
      {message.context && (message.context.page || message.context.image) && (
        <div className="flex gap-1.5 text-label uppercase tracking-wider text-text-muted">
          {message.context.page && (
            <span className="flex items-center gap-1 rounded-full border border-border-light px-2 py-0.5">
              <Browser size={11} /> Page
            </span>
          )}
          {message.context.image && (
            <span className="flex items-center gap-1 rounded-full border border-border-light px-2 py-0.5">
              <Camera size={11} /> Screenshot
            </span>
          )}
        </div>
      )}
      {/* Edit opens in place and closing it settles the text back; the first render stays still. */}
      <AnimatePresence initial={false}>
        {editing && askAgain ? (
          <motion.div key="edit" className="w-full" {...RISE}>
            <EditMessage
              initial={message.content}
              onCancel={() => setEditing(false)}
              onSave={(text) => {
                setEditing(false)
                askAgain(text)
              }}
            />
          </motion.div>
        ) : (
          <motion.div
            key="text"
            aria-label="You"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.3, ease: EASE }}
            className="max-w-[85%] whitespace-pre-wrap py-1 text-h3 leading-relaxed text-text"
          >
            {message.content}
          </motion.div>
        )}
      </AnimatePresence>
      {!editing && <MessageActions message={message} handlers={handlers} />}
    </motion.li>
  )
}

/** Edit in place, as the desktop does: saving replaces the message and asks again from it. */
function EditMessage(props: {
  initial: string
  onSave: (text: string) => void
  onCancel: () => void
}) {
  const [draft, setDraft] = useState(props.initial)
  return (
    <div className="flex w-full flex-col gap-2 rounded-md border border-border-light bg-surface/60 p-2 backdrop-blur-sm">
      <textarea
        aria-label="Edit message"
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          // As on the desktop: Enter saves and sends, Shift+Enter is a new line, Escape cancels.
          if (e.key === 'Escape') {
            e.preventDefault()
            props.onCancel()
          } else if (
            e.key === 'Enter' &&
            !e.shiftKey &&
            !e.nativeEvent.isComposing &&
            draft.trim()
          ) {
            e.preventDefault()
            props.onSave(draft)
          }
        }}
        className="field-sizing-content min-h-12 w-full resize-none bg-transparent text-h3 leading-relaxed text-text focus:outline-none"
      />
      <div className="flex justify-end gap-2">
        <motion.button
          type="button"
          whileTap={PRESS}
          onClick={props.onCancel}
          className="rounded-md px-2.5 py-1 text-meta text-text-secondary hover:bg-surface-light hover:text-text"
        >
          Cancel
        </motion.button>
        <motion.button
          type="button"
          disabled={!draft.trim()}
          {...(draft.trim() ? { whileTap: PRESS } : {})}
          onClick={() => props.onSave(draft)}
          className="rounded-md bg-primary px-2.5 py-1 text-meta text-background disabled:opacity-40"
        >
          Save &amp; submit
        </motion.button>
      </div>
    </div>
  )
}
