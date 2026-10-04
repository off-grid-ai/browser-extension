// The conversation: user turns as right-aligned bubbles, answers as full-width markdown with
// an action row underneath (copy, read aloud, regenerate) — ChatGPT's layout.
//
// Presentational. Markdown goes through react-markdown, which renders no raw HTML by
// default: a model echoing a page's <script> must come out as text, never as markup.

import { useState, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { ArrowClockwise, Browser, Camera, Check, Copy } from '@phosphor-icons/react'
import type { Message } from './useChat'
import { IconButton } from './IconButton'

export interface TranscriptProps {
  readonly messages: readonly Message[]
  readonly busy: boolean
  readonly onRegenerate: () => void
  /** Extra per-answer actions (read aloud), supplied by the panel. */
  readonly renderActions?: (message: Message) => ReactNode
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
            extra={props.renderActions?.(message)}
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
  const settled = !message.streaming && message.content.length > 0
  return (
    <li className="flex flex-col gap-1" aria-label="Off Grid">
      <div className="og-md text-h3 leading-relaxed text-text-secondary">
        {message.content ? (
          <Markdown remarkPlugins={[remarkGfm]} components={{ a: ExternalLink }}>
            {message.content}
          </Markdown>
        ) : (
          message.streaming && (
            <span className="og-pulse inline-block h-3 w-3 rounded-full bg-text" />
          )
        )}
      </div>
      {message.error && <span className="text-meta text-text-muted">{message.error}</span>}
      {settled && (
        <div className="-ml-1.5 flex items-center">
          <CopyButton text={message.content} />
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
