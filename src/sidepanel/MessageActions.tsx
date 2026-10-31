// Under each message, the desktop's way (MemoryChat MessageActions, AssistantMessageActions,
// MessageMetadata): a "..." menu (copy, resend or regenerate, read aloud, edit), the time and,
// for an answer, how long it took and its Generation details. Wording is
// shared/chat/message-meta.ts.

import { useState } from 'react'
import { motion } from 'motion/react'
import {
  ArrowClockwise,
  CaretDown,
  CaretLeft,
  CaretRight,
  Check,
  Copy,
  DotsThree,
  PencilSimple,
  Pulse,
  SpeakerHigh,
  SpeakerSlash
} from '@phosphor-icons/react'
import { formatDuration, formatTime, metricsLine } from '@shared/chat/message-meta'
import type { Message } from './useChat'
import { Button } from './Button'
import { Menu, type MenuItem } from './Menu'
import { menuPlacement, type MenuPlacement } from '@shared/chat/menu-placement'
import { EASE } from './chat-motion'

export interface MessageActionHandlers {
  /** Ask again; the current answer stays as an earlier version. Absent when busy or older. */
  readonly onRegenerate?: () => void
  /** Show another version of a regenerated answer. Absent while busy. */
  readonly onVersion?: (version: number) => void
  /** Send this prompt again as a new message. */
  readonly onResend?: (text: string) => void
  /** Put this prompt back in the composer. */
  readonly onEdit?: (text: string) => void
  readonly speech?: { readonly speaking: boolean; readonly toggle: () => void }
  /** A reply is running: Regenerate, Resend and Edit show, greyed, until it finishes. */
  readonly waiting?: boolean
  /** Offer Generation details under the answer (Settings > General). */
  readonly details?: boolean
}

const WAIT_HINT = 'When the answer finishes'

function useCopy(text: string) {
  const [copied, setCopied] = useState(false)
  return {
    copied,
    copy: () =>
      void navigator.clipboard.writeText(text).then(() => {
        setCopied(true)
        setTimeout(() => setCopied(false), 1500)
      })
  }
}

function items(message: Message, h: MessageActionHandlers, copy: ReturnType<typeof useCopy>) {
  const list: MenuItem[] = []
  if (h.speech) {
    list.push({
      label: h.speech.speaking ? 'Stop' : 'Read aloud',
      icon: h.speech.speaking ? <SpeakerSlash size={14} /> : <SpeakerHigh size={14} />,
      onSelect: h.speech.toggle
    })
  }
  if (message.content) {
    list.push({
      label: copy.copied ? 'Copied' : 'Copy',
      icon: copy.copied ? <Check size={14} /> : <Copy size={14} />,
      onSelect: copy.copy
    })
  }
  const wait = h.waiting ? { disabled: true, hint: WAIT_HINT } : {}
  if (message.role === 'assistant' && h.onRegenerate) {
    list.push({
      label: 'Regenerate',
      icon: <ArrowClockwise size={14} />,
      onSelect: h.onRegenerate,
      ...wait
    })
  }
  if (message.role === 'user' && h.onResend) {
    const resend = h.onResend
    list.push({
      label: 'Resend',
      icon: <ArrowClockwise size={14} />,
      onSelect: () => resend(message.content),
      ...wait
    })
  }
  if (message.role === 'user' && h.onEdit) {
    const edit = h.onEdit
    list.push({
      label: 'Edit',
      icon: <PencilSimple size={14} />,
      onSelect: () => edit(message.content),
      ...wait
    })
  }
  return list
}

export function MessageActions(props: {
  readonly message: Message
  readonly handlers: MessageActionHandlers
}) {
  const { message } = props
  const [open, setOpen] = useState(false)
  const [placement, setPlacement] = useState<MenuPlacement>('below')
  const [details, setDetails] = useState(false)
  const copy = useCopy(message.content)
  const menu = items(message, props.handlers, copy)
  const line = props.handlers.details ? metricsLine(message.metrics) : null
  const end = message.role === 'user' ? 'justify-end' : ''
  // Settles in under its message, quiet until the message is hovered or focused.
  return (
    <motion.div
      initial={{ opacity: 0, y: -3 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: EASE, delay: 0.1 }}
    >
      <div
        className={`flex flex-wrap items-center gap-x-3 gap-y-1 opacity-70 transition-opacity duration-300 focus-within:opacity-100 group-hover/turn:opacity-100 has-[[aria-expanded=true]]:opacity-100 ${end}`}
      >
        <Versions message={message} onVersion={props.handlers.onVersion} />
        {menu.length > 0 && (
          <span className="relative">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Message actions"
              title="Message actions"
              aria-expanded={open}
              onClick={(e) => {
                // Measured as it opens: the chat's scroll area cuts off anything past its edge.
                const area = e.currentTarget.closest('[data-scroll-area]')
                const below = area
                  ? area.getBoundingClientRect().bottom -
                    e.currentTarget.getBoundingClientRect().bottom
                  : Infinity
                setPlacement(
                  menuPlacement({
                    spaceBelow: below,
                    items: menu.length,
                    alignEnd: message.role === 'user'
                  })
                )
                setOpen((v) => !v)
              }}
              className={`rounded-full px-1 text-text-muted transition-[color,background-color,scale] duration-300 hover:bg-surface-light hover:text-text active:scale-90 ${open ? 'bg-surface-light text-text' : ''}`}
            >
              <DotsThree size={18} weight="bold" aria-hidden="true" />
            </Button>
            {open && (
              <Menu
                items={menu}
                onClose={() => setOpen(false)}
                placement={placement}
                label="Message actions"
              />
            )}
          </span>
        )}
        {message.createdAt !== undefined && (
          <span className="text-meta tabular-nums text-text-muted">
            {formatTime(message.createdAt)}
            {message.generationMs !== undefined && (
              <span className="ml-2 text-primary">{formatDuration(message.generationMs)}</span>
            )}
          </span>
        )}
        {line && (
          <Button
            variant="ghost"
            aria-expanded={details}
            onClick={() => setDetails((v) => !v)}
            className="group flex items-center gap-1.5 text-label text-text-muted transition-colors hover:text-text-secondary"
          >
            <Pulse
              size={12}
              aria-hidden="true"
              className="transition-[color,scale] duration-300 group-hover:scale-110 group-hover:text-primary"
            />
            Generation details
            <CaretDown
              size={12}
              aria-hidden="true"
              className={`transition-[rotate,translate] duration-[460ms] ease-[cubic-bezier(0.34,1.56,0.64,1)] group-hover:translate-y-px ${details ? 'rotate-180' : ''}`}
            />
          </Button>
        )}
        {line && details && (
          <motion.p
            initial={{ opacity: 0, x: -6 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.35, ease: EASE }}
            className="basis-full border-l border-primary/40 pl-3 text-label tabular-nums text-text-muted [overflow-wrap:anywhere]"
          >
            {line}
          </motion.p>
        )}
      </div>
    </motion.div>
  )
}

/** ‹ 2/3 ›: step through the versions of a regenerated answer, as the desktop does. */
function Versions(props: { message: Message; onVersion: ((v: number) => void) | undefined }) {
  // This session's own regenerations, or the versions Desktop keeps for this turn.
  const local = props.message.variants
  const count = local ? local.length : (props.message.desktopVersions?.count ?? 0)
  const variantIndex = local
    ? (props.message.variantIndex ?? 0)
    : (props.message.desktopVersions?.index ?? 0)
  if (count <= 1) {
    return null
  }
  const go = props.onVersion
  const step =
    'grid place-items-center rounded-full p-0.5 transition-[color,scale] duration-300 hover:text-primary active:scale-75 disabled:opacity-30'
  return (
    <span className="flex items-center gap-1 text-meta tabular-nums text-text-muted">
      <Button
        variant="ghost"
        size="icon"
        aria-label="Previous answer"
        disabled={!go || variantIndex <= 0}
        onClick={() => go?.(variantIndex - 1)}
        title="Previous answer"
        className={step}
      >
        <CaretLeft size={12} weight="bold" aria-hidden="true" />
      </Button>
      {/* The count slides the way the versions step. */}
      <motion.span
        key={variantIndex}
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: EASE }}
        className="inline-block"
      >
        {variantIndex + 1}/{count}
      </motion.span>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Next answer"
        disabled={!go || variantIndex >= count - 1}
        onClick={() => go?.(variantIndex + 1)}
        title="Next answer"
        className={step}
      >
        <CaretRight size={12} weight="bold" aria-hidden="true" />
      </Button>
    </span>
  )
}
