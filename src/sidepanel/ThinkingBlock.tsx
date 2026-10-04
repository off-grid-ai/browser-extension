// The model's reasoning, OGAD's way (desktop ChatThinkingBlock.tsx): a quiet "Thinking…"
// line with dots while it reasons, open so the user sees it working; afterwards a collapsed
// "Thought process" they can expand.

import { useEffect, useState } from 'react'
import { Brain, CaretDown } from '@phosphor-icons/react'
import { LoadingDots } from '@/ui/LoadingDots'

export function ThinkingBlock(props: { readonly content: string; readonly live: boolean }) {
  const [open, setOpen] = useState(props.live)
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
        <div className="og-rise mt-1 max-h-60 overflow-y-auto whitespace-pre-wrap border-l-2 border-border-light pl-3 text-[11px] leading-relaxed text-text-muted">
          {props.content}
        </div>
      )}
    </div>
  )
}
