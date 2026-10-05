// The model's reasoning, OGAD's way (desktop ChatThinkingBlock.tsx): a quiet "Thinking…"
// line with dots while it reasons, open so the user sees it working; afterwards a collapsed
// "Thought process" they can expand.

import { Brain } from '@phosphor-icons/react'
import { LoadingDots } from '@/ui/LoadingDots'
import { ChatMarkdown } from './ChatMarkdown'
import { LiveDisclosure } from './LiveDisclosure'

export function ThinkingBlock(props: { readonly content: string; readonly live: boolean }) {
  return (
    <LiveDisclosure
      live={props.live}
      summary={
        <>
          <Brain size={12} className="text-text-muted" aria-hidden="true" />
          <span>{props.live ? 'Thinking…' : 'Thought process'}</span>
          {props.live && <LoadingDots size="small" />}
        </>
      }
    >
      {/* Full height, as the desktop shows it: the chat's own scroll follows the stream, and
          a capped box with its own scroll showed a few lines at a time in a 400px panel. */}
      <div className="border-l-2 border-border-light pl-3">
        <ChatMarkdown
          content={props.content}
          className="text-[11px] leading-relaxed text-text-muted"
        />
      </div>
    </LiveDisclosure>
  )
}
