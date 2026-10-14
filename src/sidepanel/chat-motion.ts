// The chat surfaces' one motion vocabulary, so every part moves in the same time: the library's
// expo-out ease and 0.4s base, one spring for things that follow, one press, one rise.
// Reduced motion is honoured once, by Panel's MotionConfig.

import type { Transition } from 'motion/react'

export const EASE = [0.16, 1, 0.3, 1] as const
export const BASE = 0.4
/** Between items that arrive together. */
export const STAGGER = 0.05

/** For things that follow the hand or glide between places. */
export const SPRING: Transition = { type: 'spring', stiffness: 420, damping: 34 }
/** A press that gives way and springs back. */
export const PRESS = { scale: 0.97 } as const

/**
 * Arrives once: a short rise out of a soft blur. The filter is cleared when it lands, because any
 * filter (even blur(0)) would trap the fixed scrims of menus opened inside.
 */
export const RISE = {
  initial: { opacity: 0, y: 8, filter: 'blur(4px)' },
  animate: { opacity: 1, y: 0, filter: 'blur(0px)', transitionEnd: { filter: 'none' } },
  transition: { duration: BASE, ease: EASE }
} as const

/** A small icon or chip that swaps in place (send and stop, a status mark). */
export const SWAP = {
  initial: { opacity: 0, scale: 0.5, rotate: -30 },
  animate: { opacity: 1, scale: 1, rotate: 0 },
  exit: { opacity: 0, scale: 0.5, rotate: 30 },
  transition: { type: 'spring', stiffness: 500, damping: 28 }
} as const

/** Delay for the i-th of a group arriving together, capped so long lists stay quick. */
export const staggered = (i: number, cap = 8) => Math.min(i, cap) * STAGGER

/** A transcript turn's arrival: from its own side, out of a soft blur, then nothing left behind. */
export function arrive(from: 'user' | 'assistant', delay: number) {
  return {
    initial: { ...RISE.initial, ...(from === 'user' ? { x: 10, y: 4 } : {}) },
    animate: { ...RISE.animate, x: 0 },
    transition: { ...RISE.transition, delay }
  }
}

/** TextShimmer in the panel's own ink, in both themes. */
export const SHIMMER =
  '[--base-color:rgb(var(--og-rgb-text-muted))] [--base-gradient-color:rgb(var(--og-rgb-text))] dark:[--base-color:rgb(var(--og-rgb-text-muted))] dark:[--base-gradient-color:rgb(var(--og-rgb-text))]'

/**
 * The library IconButton's shape and press, for icon-only buttons that must keep a data-testid or
 * aria-busy (IconButton takes neither). Name it with aria-label and title, as IconButton does.
 * ICON_SHAPE carries no colour, for a button that sets its own; ICON_ACTION is the quiet default.
 */
export const ICON_SHAPE =
  'grid h-8 w-8 shrink-0 place-items-center rounded-full transition-[color,background-color,border-color,box-shadow,scale] duration-300 focus-visible:outline focus-visible:outline-1 focus-visible:outline-primary active:scale-[0.92] disabled:active:scale-100'
export const ICON_ACTION = `${ICON_SHAPE} text-text-muted hover:bg-surface-light hover:text-text disabled:text-text-disabled disabled:hover:bg-transparent`
