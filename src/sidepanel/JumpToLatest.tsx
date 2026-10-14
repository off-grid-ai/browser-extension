// The scroll area's "Scroll to latest message": it springs up when the reader leaves the end of
// the conversation and drops away once they are back. Where it sits is Panel's; following the
// stream is useFollowBottom.

import { AnimatePresence, motion } from 'motion/react'
import { ArrowDown } from '@phosphor-icons/react'
import { SPRING } from './chat-motion'

export function JumpToLatest(props: { show: boolean; onJump: () => void }) {
  return (
    <div className="pointer-events-none sticky bottom-1 flex justify-center">
      <AnimatePresence>
        {props.show && (
          <motion.button
            key="jump"
            type="button"
            aria-label="Scroll to latest message"
            title="Scroll to latest message"
            onClick={props.onJump}
            initial={{ opacity: 0, y: 12, scale: 0.8 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.8 }}
            transition={SPRING}
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.9 }}
            className="group pointer-events-auto rounded-full border border-border-light bg-surface/80 p-1.5 text-text-muted shadow-[0_8px_20px_-10px_rgb(0_0_0/0.7)] backdrop-blur-md hover:text-text"
          >
            <ArrowDown
              size={14}
              aria-hidden="true"
              className="transition-[translate] duration-300 group-hover:translate-y-0.5"
            />
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  )
}
