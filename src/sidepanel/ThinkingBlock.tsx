// The model's reasoning, OGAD's way (desktop ChatThinkingBlock.tsx): a quiet "Thinking…"
// line while it reasons, open so the user sees it working; afterwards a collapsed "Thought
// process" they can expand. While live the words shimmer and the brain breathes; when it settles
// the label eases over.

import { Brain } from '@phosphor-icons/react'
import { motion } from 'motion/react'
import { TextShimmer } from '@offgrid/operator-ui/operator/text-shimmer'
import { EASE, SHIMMER } from './chat-motion'
import { ChatMarkdown } from './ChatMarkdown'
import { LiveDisclosure } from './LiveDisclosure'

export function ThinkingBlock(props: { readonly content: string; readonly live: boolean }) {
  return (
    <LiveDisclosure
      live={props.live}
      summary={
        <>
          <Brain
            size={12}
            className={props.live ? 'animate-pulse text-primary' : 'text-text-muted'}
            aria-hidden="true"
          />
          {props.live ? (
            <TextShimmer as="span" duration={1.6} className={SHIMMER}>
              Thinking…
            </TextShimmer>
          ) : (
            <motion.span
              initial={{ opacity: 0, filter: 'blur(3px)' }}
              animate={{ opacity: 1, filter: 'blur(0px)', transitionEnd: { filter: 'none' } }}
              transition={{ duration: 0.35, ease: EASE }}
            >
              Thought process
            </motion.span>
          )}
        </>
      }
    >
      {/* Full height, as the desktop shows it: the chat's own scroll follows the stream, and
          a capped box with its own scroll showed a few lines at a time in a 400px panel. */}
      <div
        aria-busy={props.live}
        className={`border-l-2 pl-3 transition-colors duration-500 ${props.live ? 'border-primary/40' : 'border-border-light'}`}
      >
        <ChatMarkdown
          content={props.content}
          className="text-[11px] leading-relaxed text-text-muted"
        />
      </div>
    </LiveDisclosure>
  )
}
