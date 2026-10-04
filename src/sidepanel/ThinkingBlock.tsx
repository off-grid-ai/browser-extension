// The model's reasoning, OGAD's way (desktop ChatThinkingBlock.tsx): a quiet "Thinking…"
// line with dots while it reasons, open so the user sees it working; afterwards a collapsed
// "Thought process" they can expand.

import { useEffect, useRef, useState } from 'react'
import { Brain, CaretDown } from '@phosphor-icons/react'
import { LoadingDots } from '@/ui/LoadingDots'
import { ChatMarkdown } from './ChatMarkdown'

export function ThinkingBlock(props: { readonly content: string; readonly live: boolean }) {
  const [open, setOpen] = useState(props.live)
  const box = useRef<HTMLDivElement>(null)
  // While it streams, keep the newest line in view, as the desktop does.
  useEffect(() => {
    if (props.live && box.current) {
      box.current.scrollTop = box.current.scrollHeight
    }
  }, [props.content, props.live])
  // Collapse once the answer starts, the way OGAD tucks it away.
  useEffect(() => {
    if (!props.live) {
      setOpen(false)
    }
  }, [props.live])
  return (
    <div className="w-full">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="group inline-flex items-center gap-1.5 text-[11px] text-text-muted transition-colors hover:text-text-secondary"
      >
        <Brain size={12} className="text-text-disabled" aria-hidden="true" />
        <span>{props.live ? 'Thinking…' : 'Thought process'}</span>
        {props.live && <LoadingDots size="small" />}
        <CaretDown
          size={12}
          className={`transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>
      {open && (
        <div
          ref={box}
          className="og-rise mt-1 max-h-60 overflow-y-auto border-l-2 border-border-light pl-3"
        >
          <ChatMarkdown
            content={props.content}
            className="text-[11px] leading-relaxed text-text-muted"
          />
        </div>
      )}
    </div>
  )
}
