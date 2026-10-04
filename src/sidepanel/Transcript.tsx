// The conversation: user turns as right-aligned bubbles, answers as full-width markdown with
// an action row underneath (copy, read aloud, regenerate) — ChatGPT's layout.
//
// Presentational. Markdown goes through react-markdown, which renders no raw HTML by
// default: a model echoing a page's <script> must come out as text, never as markup.

import { useState, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  ArrowClockwise,
  Browser,
  Camera,
  Check,
  CheckCircle,
  Copy,
  DownloadSimple,
  XCircle
} from '@phosphor-icons/react'
import type { AgentStep } from './chat-state'
import { ThinkingBlock } from './ThinkingBlock'
import { LoadingDots } from '@/ui/LoadingDots'
import type { Message } from './useChat'
import { IconButton } from './IconButton'

export interface TranscriptProps {
  readonly messages: readonly Message[]
  readonly busy: boolean
  readonly onRegenerate: () => void
  /** Extra per-answer actions (read aloud), supplied by the panel. */
  readonly renderActions?: (message: Message, key: string) => ReactNode
  /** Distinguishes messages across chats, so per-message state (speaking) does not leak. */
  readonly chatKey?: string
}

export function Transcript(props: TranscriptProps) {
  const lastAssistant = props.messages.map((m) => m.role).lastIndexOf('assistant')
  return (
    <ul className="flex flex-col gap-5">
      {props.messages.map((message, i) =>
        message.role === 'user' ? (
          <UserTurn key={i} message={message} />
        ) : (
          <AssistantTurn
            key={i}
            message={message}
            canRegenerate={i === lastAssistant && !props.busy}
            onRegenerate={props.onRegenerate}
            extra={props.renderActions?.(message, `${props.chatKey ?? ''}:${i}`)}
          />
        )
      )}
    </ul>
  )
}

function UserTurn({ message }: { message: Message }) {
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
      <div
        aria-label="You"
        className="max-w-[85%] whitespace-pre-wrap rounded-2xl bg-surface-light px-3 py-2 text-h3 leading-relaxed text-text"
      >
        {message.content}
      </div>
    </li>
  )
}

function AssistantTurn(props: {
  message: Message
  canRegenerate: boolean
  onRegenerate: () => void
  extra: ReactNode
}) {
  const { message } = props
  const settled = !message.streaming && (message.content.length > 0 || Boolean(message.image))
  return (
    <li className="flex flex-col gap-1" aria-label="Off Grid">
      {message.reasoning && (
        <ThinkingBlock
          content={message.reasoning}
          live={Boolean(message.streaming) && !message.content}
        />
      )}
      {message.steps && message.steps.length > 0 && <Steps steps={message.steps} />}
      {message.image && <GeneratedImage src={message.image} />}
      <AnswerBody message={message} />
      {message.error && <span className="text-meta text-text-muted">{message.error}</span>}
      {settled && (
        <div className="-ml-1.5 flex items-center">
          {message.content && <CopyButton text={message.content} />}
          {props.extra}
          {props.canRegenerate && (
            <IconButton label="Regenerate" onClick={props.onRegenerate}>
              <ArrowClockwise size={15} />
            </IconButton>
          )}
        </div>
      )}
    </li>
  )
}

/** The answer text, or OGAD's dots while nothing (not even reasoning) has arrived yet. */
function AnswerBody({ message }: { message: Message }) {
  if (message.content) {
    return (
      <div className="og-md text-h3 leading-relaxed text-text-secondary">
        <Markdown remarkPlugins={[remarkGfm]} components={{ a: ExternalLink }}>
          {message.content}
        </Markdown>
      </div>
    )
  }
  const waiting = message.streaming && !message.image && !message.reasoning
  return waiting ? <LoadingDots /> : null
}

/** What the agent did, live: one line per step, spinner while running. */
function Steps({ steps }: { steps: readonly AgentStep[] }) {
  return (
    <ol
      aria-label="Agent steps"
      className="mb-1 flex flex-col gap-1 border-l border-border-light pl-2.5"
    >
      {steps.map((step) => (
        <li key={step.id} className="flex items-center gap-1.5 text-meta text-text-muted">
          {step.status === 'running' && (
            <span className="inline-block h-2.5 w-2.5 animate-spin rounded-full border border-text-muted border-t-transparent" />
          )}
          {step.status === 'done' && <CheckCircle size={12} className="text-primary" />}
          {step.status === 'failed' && <XCircle size={12} />}
          <span className={step.status === 'running' ? 'text-text-secondary' : ''}>
            {step.label}
          </span>
        </li>
      ))}
    </ol>
  )
}

function GeneratedImage({ src }: { src: string }) {
  return (
    <figure className="group relative w-fit overflow-hidden rounded-xl border border-border-light">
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

function ExternalLink(props: { href?: string | undefined; children?: ReactNode }) {
  return (
    <a href={props.href} target="_blank" rel="noreferrer noopener">
      {props.children}
    </a>
  )
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <IconButton
      label={copied ? 'Copied' : 'Copy'}
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        })
      }}
    >
      {copied ? <Check size={15} /> : <Copy size={15} />}
    </IconButton>
  )
}
