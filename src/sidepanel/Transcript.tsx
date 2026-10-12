// The conversation, the way Off Grid AI Desktop lays it out: user turns right-aligned as plain
// text (no bubble), answers as full-width markdown with an action row (copy, read aloud, regenerate).
//
// Presentational. Markdown goes through react-markdown, which renders no raw HTML by
// default: a model echoing a page's <script> must come out as text, never as markup.

import { useState } from 'react'
import { ArrowClockwise, Browser, Camera, DownloadSimple } from '@phosphor-icons/react'
import { ToolRows } from './ToolRows'
import { TaskRow } from './TaskRow'
import { workState } from './work-state'
import { ThinkingBlock } from './ThinkingBlock'
import { ChatMarkdown } from './ChatMarkdown'
import { LoadingDots } from '@/ui/LoadingDots'
import type { Message } from './useChat'
import type { TaskControlIntent } from '@shared/agent/task-view'
import { MessageActions, type MessageActionHandlers } from './MessageActions'

export interface TranscriptProps {
  readonly messages: readonly Message[]
  readonly busy: boolean
  /** Regenerate the answer at this index (any answer, failed ones too). */
  readonly onRegenerate: (index: number) => void
  /** Show another version of the answer at `index`. */
  readonly onVersion?: (index: number, version: number) => void
  /** Send a prompt again as a new message. */
  /** Ask the user message at `index` again as `text` (Resend, or a saved Edit), in place. */
  readonly onAskAgain?: (index: number, text: string) => void
  /** Put a prompt back in the composer. */
  /** Read-aloud for one answer, keyed per chat so it does not leak across chats. */
  readonly speechFor?: (message: Message, key: string) => MessageActionHandlers['speech']
  /** Distinguishes messages across chats, so per-message state (speaking) does not leak. */
  readonly chatKey?: string
  /** Offer Generation details under answers (Settings > General, off by default). */
  readonly showDetails?: boolean
  /** Stop the open turn: a running Web Use task offers it on its row, as OGAM does. */
  readonly onStop?: () => void
  /** Pause, Continue, Resume or Take Over the open turn's Desktop task. */
  readonly onTaskControl?: (intent: Exclude<TaskControlIntent, 'stop'>) => void
  /** A detail or a correction for the open turn's Desktop task. */
  readonly onTaskGuide?: (text: string) => void
}

export function Transcript(props: TranscriptProps) {
  const taskHandlers: TaskHandlers = {
    ...(props.onStop ? { onStop: props.onStop } : {}),
    ...(props.onTaskControl ? { onTaskControl: props.onTaskControl } : {}),
    ...(props.onTaskGuide ? { onTaskGuide: props.onTaskGuide } : {})
  }
  return (
    <ul className="flex flex-col gap-5">
      {props.messages.map((message, i) =>
        message.role === 'user' ? (
          <UserTurn
            key={i}
            message={message}
            waiting={props.busy}
            {...(props.onAskAgain
              ? { askAgain: (text: string) => props.onAskAgain?.(i, text) }
              : {})}
          />
        ) : (
          <AssistantTurn
            key={i}
            message={message}
            task={taskHandlers}
            handlers={{
              onRegenerate: () => props.onRegenerate(i),
              waiting: props.busy,
              details: props.showDetails === true,
              ...versions(props, i),
              ...speech(props, message, i)
            }}
          />
        )
      )}
    </ul>
  )
}

function versions(props: TranscriptProps, i: number) {
  const show = props.onVersion
  return show && !props.busy ? { onVersion: (v: number) => show(i, v) } : {}
}

function speech(props: TranscriptProps, message: Message, i: number) {
  const control = message.content
    ? props.speechFor?.(message, `${props.chatKey ?? ''}:${i}`)
    : undefined
  return control ? { speech: control } : {}
}

function UserTurn(props: {
  message: Message
  askAgain?: (text: string) => void
  waiting: boolean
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
    <li className="flex flex-col items-end gap-1">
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
      {editing && askAgain ? (
        <EditMessage
          initial={message.content}
          onCancel={() => setEditing(false)}
          onSave={(text) => {
            setEditing(false)
            askAgain(text)
          }}
        />
      ) : (
        <div
          aria-label="You"
          className="max-w-[85%] whitespace-pre-wrap py-1 text-h3 leading-relaxed text-text"
        >
          {message.content}
        </div>
      )}
      {!editing && <MessageActions message={message} handlers={handlers} />}
    </li>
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
    <div className="flex w-full flex-col gap-2 rounded-md border border-border-light p-2">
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
        <button
          type="button"
          onClick={props.onCancel}
          className="rounded-md px-2.5 py-1 text-meta text-text-secondary hover:text-text"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={!draft.trim()}
          onClick={() => props.onSave(draft)}
          className="rounded-md bg-primary px-2.5 py-1 text-meta text-background disabled:opacity-40"
        >
          Save &amp; submit
        </button>
      </div>
    </div>
  )
}

/** What the open turn's Desktop task row can do: Stop the turn, or control the task. */
interface TaskHandlers {
  onStop?: () => void
  onTaskControl?: (intent: Exclude<TaskControlIntent, 'stop'>) => void
  onTaskGuide?: (text: string) => void
}

function AssistantTurn(props: {
  message: Message
  handlers: MessageActionHandlers
  task: TaskHandlers
}) {
  const { message } = props
  // A failed answer keeps its actions too, so it can be regenerated, as in the desktop.
  const settled =
    !message.streaming &&
    (message.content.length > 0 ||
      Boolean(message.image) ||
      Boolean(message.error) ||
      Boolean(message.stopped))
  return (
    <li className="flex flex-col gap-1" aria-label="Off Grid">
      {message.reasoning && (
        <ThinkingBlock
          content={message.reasoning}
          // Open as "Thinking…" for the whole reply, as the desktop does; collapsed once settled.
          live={Boolean(message.streaming)}
        />
      )}
      <WorkRows message={message} task={props.task} />
      {message.image && <GeneratedImage src={message.image} />}
      <AnswerBody message={message} />
      {/* Stopped by the user: what arrived stays, said as the desktop says it, no error. */}
      {message.stopped && !message.steps?.length && (
        <span className="text-meta text-text-muted">Work stopped</span>
      )}
      {message.error && (
        <span className="flex flex-wrap items-center gap-2 text-meta text-text-muted">
          {message.error}
          {props.handlers.onRegenerate && !props.handlers.waiting && (
            <button
              type="button"
              onClick={props.handlers.onRegenerate}
              className="inline-flex items-center gap-1 rounded-md border border-border-light px-2 py-0.5 text-text-secondary hover:text-text"
            >
              <ArrowClockwise size={12} aria-hidden="true" /> Retry
            </button>
          )}
        </span>
      )}
      {settled && <MessageActions message={message} handlers={props.handlers} />}
    </li>
  )
}

/** What the turn did: the desktop's Web Use task, and any step rows of the panel's own run. */
function WorkRows({ message, task }: { message: Message; task: TaskHandlers }) {
  const { onStop, onTaskControl, onTaskGuide } = task
  return (
    <>
      {message.task && (
        <TaskRow
          task={message.task}
          toolName={
            message.steps?.find((step) => step.label === 'web_use' || step.label === 'computer_use')
              ?.label ?? 'web_use'
          }
          frames={message.frames ?? []}
          live={Boolean(message.streaming)}
          {...(message.generationMs === undefined ? {} : { ms: message.generationMs })}
          {...(onStop ? { onStop } : {})}
          {...(onTaskControl ? { onControl: onTaskControl } : {})}
          {...(onTaskGuide ? { onGuide: onTaskGuide } : {})}
          {...(message.guidance ? { guidance: message.guidance } : {})}
        />
      )}
      {message.steps && message.steps.length > 0 && (
        <ToolRows steps={message.steps} state={workState(message)} />
      )}
    </>
  )
}

/** The answer text, or OGAD's dots while nothing (not even reasoning) has arrived yet. */
function AnswerBody({ message }: { message: Message }) {
  if (message.content) {
    return (
      <ChatMarkdown
        content={message.content}
        className="text-h3 leading-relaxed text-text-secondary"
      />
    )
  }
  const waiting = message.streaming && !message.image && !message.reasoning
  return waiting ? <LoadingDots /> : null
}

function GeneratedImage({ src }: { src: string }) {
  return (
    <figure className="group relative w-fit overflow-hidden rounded-md border border-border-light">
      <img src={src} alt="Generated image" className="block max-h-80 max-w-full" />
      <a
        href={src}
        download="off-grid-image.jpg"
        aria-label="Download image"
        title="Download image"
        className="absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-full bg-background/80 text-text opacity-0 group-hover:opacity-100 focus:opacity-100"
      >
        <DownloadSimple size={14} />
      </a>
    </figure>
  )
}
