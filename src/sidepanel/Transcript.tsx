// The conversation, the way Off Grid AI Desktop lays it out: user turns right-aligned as plain
// text (no bubble), answers as full-width markdown with an action row (copy, read aloud, regenerate).
//
// Presentational. Markdown goes through react-markdown, which renders no raw HTML by
// default: a model echoing a page's <script> must come out as text, never as markup.
//
// Each turn rises in once, when it arrives; a streaming answer only grows, it never re-animates.
// Opening another chat cascades its latest turns in.

import { useState } from 'react'
import { motion } from 'motion/react'
import { ArrowClockwise, DownloadSimple } from '@phosphor-icons/react'
import { ToolRows } from './ToolRows'
import { TaskRow } from './TaskRow'
import { workState } from './work-state'
import { ThinkingBlock } from './ThinkingBlock'
import { ChatMarkdown } from './ChatMarkdown'
import { LoadingDots } from '@/ui/LoadingDots'
import type { Message } from './useChat'
import type { TaskControlIntent } from '@shared/agent/task-view'
import { MessageActions, type MessageActionHandlers } from './MessageActions'
import { arrive, EASE, PRESS, STAGGER } from './chat-motion'
import { UserTurn } from './UserTurn'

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
  const arrival = useArrival(props.chatKey ?? '', props.messages.length)
  return (
    <ul key={arrival.generation} className="flex flex-col gap-5">
      {props.messages.map((message, i) =>
        message.role === 'user' ? (
          <UserTurn
            key={i}
            delay={arrival.delay(i)}
            message={message}
            waiting={props.busy}
            {...(props.onAskAgain
              ? { askAgain: (text: string) => props.onAskAgain?.(i, text) }
              : {})}
          />
        ) : (
          <AssistantTurn
            key={i}
            delay={arrival.delay(i)}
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

/**
 * Which turns arrive, and when. Another chat is a new list (its generation), whose latest turns
 * cascade in; the first send naming a new chat ('' to an id) is the same list, so nothing replays.
 * Turns added later arrive at once.
 */
function useArrival(chatKey: string, count: number) {
  const [list, setList] = useState({ chatKey, generation: 0, base: count })
  if (list.chatKey !== chatKey) {
    const switched = list.chatKey !== ''
    setList({
      chatKey,
      generation: switched ? list.generation + 1 : list.generation,
      base: switched ? count : list.base
    })
  }
  const first = Math.max(0, list.base - 6)
  return {
    generation: list.generation,
    delay: (i: number) => (i < list.base ? Math.min(Math.max(i - first, 0), 5) * STAGGER : 0)
  }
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
  delay: number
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
    <motion.li
      {...arrive('assistant', props.delay)}
      className="group/turn flex flex-col gap-1"
      aria-label="Off Grid"
    >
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
            <motion.button
              type="button"
              whileTap={PRESS}
              onClick={props.handlers.onRegenerate}
              className="group inline-flex items-center gap-1 rounded-md border border-border-light px-2 py-0.5 text-text-secondary hover:border-text-disabled hover:text-text"
            >
              <ArrowClockwise
                size={12}
                aria-hidden="true"
                className="transition-[rotate] duration-500 group-hover:-rotate-90"
              />{' '}
              Retry
            </motion.button>
          )}
        </span>
      )}
      {settled && <MessageActions message={message} handlers={props.handlers} />}
    </motion.li>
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
    // Mounted when the first words arrive, so it fades in once; the stream then only grows.
    return (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.3, ease: EASE }}
      >
        <ChatMarkdown
          content={message.content}
          className="text-h3 leading-relaxed text-text-secondary"
        />
      </motion.div>
    )
  }
  const waiting = message.streaming && !message.image && !message.reasoning
  return waiting ? <LoadingDots /> : null
}

function GeneratedImage({ src }: { src: string }) {
  return (
    <motion.figure
      initial={{ opacity: 0, scale: 0.97, filter: 'blur(10px)' }}
      animate={{ opacity: 1, scale: 1, filter: 'blur(0px)', transitionEnd: { filter: 'none' } }}
      transition={{ duration: 0.6, ease: EASE }}
      className="group relative w-fit overflow-hidden rounded-md border border-border-light"
    >
      <img
        src={src}
        alt="Generated image"
        className="block max-h-80 max-w-full transition-[scale] duration-500 group-hover:scale-[1.02]"
      />
      <a
        href={src}
        download="off-grid-image.jpg"
        aria-label="Download image"
        title="Download image"
        className="absolute right-2 top-2 grid h-7 w-7 -translate-y-1 place-items-center rounded-full bg-background/80 text-text opacity-0 backdrop-blur-sm transition-[opacity,translate,scale] duration-300 hover:scale-110 focus:translate-y-0 focus:opacity-100 active:scale-95 group-hover:translate-y-0 group-hover:opacity-100"
      >
        <DownloadSimple size={14} />
      </a>
    </motion.figure>
  )
}
