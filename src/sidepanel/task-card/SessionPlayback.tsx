// The task's screen, as mobile's session playback: the live screen while the task is in hand,
// with Back into every saved screen and Forward to live again; a replay with Play, a scrubber and
// full screen once it settles, or while looking back. The navigation rules are task-view.ts.
//
// Each new screen settles over the last, the pointer mark ripples where the task acts, the live
// label breathes, and while the first screen is on its way its frame is held by a skeleton. The
// scrubber stays a plain range input.

import { useEffect, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Skeleton } from '@offgrid/operator-ui/operator/coss/skeleton'
import { TextShimmer } from '@offgrid/operator-ui/operator/text-shimmer'
import { ArrowsOut, CaretLeft, CaretRight, Pause, Play, X } from '@phosphor-icons/react'
import { LoadingDots } from '@/ui/LoadingDots'
import {
  playbackBack,
  playbackForward,
  playbackView,
  type PlaybackPlace,
  type PlaybackView,
  type TaskFrame
} from '@shared/agent/task-view'
import { Button } from '../Button'
import { EASE, ICON_ACTION, SHIMMER, SWAP } from '../chat-motion'

/** How long each step's screen shows while the replay plays. */
const REPLAY_STEP_MS = 1200
const NAV_BUTTON =
  'rounded-full text-text-muted transition-[color,scale] duration-300 hover:text-text enabled:active:scale-75 disabled:opacity-30'

function Frame(props: { frame: TaskFrame; label: string }) {
  const { at } = props.frame
  return (
    <div
      data-testid="task-session-frame"
      className="relative overflow-hidden rounded-md border border-border-light"
    >
      {/* A new screen settles in over the last one rather than cutting to it. */}
      <motion.img
        // The image's tail tells screens apart without keying on a whole data URL.
        key={props.frame.image.slice(-48)}
        src={props.frame.image}
        alt={props.label}
        initial={{ opacity: 0.4 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.35, ease: EASE }}
        className="block w-full"
      />
      {at && (
        <span
          data-testid="task-session-cursor"
          aria-hidden="true"
          className="absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-primary shadow-[0_0_10px_rgb(var(--og-rgb-primary)/0.8)] transition-[left,top] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]"
          style={{ left: `${at.x * 100}%`, top: `${at.y * 100}%` }}
        >
          <span
            key={`${at.x}:${at.y}`}
            className="absolute -inset-1 animate-ping rounded-full border border-primary/60 [animation-iteration-count:2]"
          />
        </span>
      )}
    </div>
  )
}

function PlaybackHeader(props: {
  live: boolean
  count: number
  view: PlaybackView
  reviewing: boolean
  onBack: () => void
  onForward: () => void
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="flex items-center gap-1.5 text-label font-medium tracking-wide text-text-muted">
        {props.live && (
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary shadow-[0_0_8px_rgb(var(--og-rgb-primary)/0.9)]"
          />
        )}
        {props.live ? 'LIVE VIEW' : 'SESSION REPLAY'}
      </span>
      <span className="flex-1" />
      {props.count > 0 && (
        <>
          <Button
            variant="ghost"
            size="icon"
            data-testid="task-session-previous"
            aria-label="Show previous task step"
            title="Show previous task step"
            disabled={!props.view.canBack}
            onClick={props.onBack}
            className={NAV_BUTTON}
          >
            <CaretLeft size={13} aria-hidden="true" />
          </Button>
          <span className="text-meta text-text-muted">{props.view.label}</span>
          <Button
            variant="ghost"
            size="icon"
            data-testid="task-session-next"
            aria-label={props.live && props.reviewing ? 'Back to live' : 'Show next task step'}
            title={props.live && props.reviewing ? 'Back to live' : 'Show next task step'}
            disabled={!props.view.canForward}
            onClick={props.onForward}
            className={NAV_BUTTON}
          >
            <CaretRight size={13} aria-hidden="true" />
          </Button>
        </>
      )}
    </div>
  )
}

function PlaybackBar(props: {
  label: string
  count: number
  playing: boolean
  full: boolean
  onPlay: () => void
  onFull: () => void
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="min-w-0 flex-1 truncate text-meta text-text-secondary">{props.label}</span>
      {props.count > 1 && (
        <Button
          variant="ghost"
          size="icon"
          data-testid="task-session-toggle"
          aria-label={props.playing ? 'Pause' : 'Play'}
          title={props.playing ? 'Pause' : 'Play'}
          onClick={props.onPlay}
          className={`${ICON_ACTION} border border-border-light hover:border-text-disabled`}
        >
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span key={props.playing ? 'pause' : 'play'} className="grid" {...SWAP}>
              {props.playing ? (
                <Pause size={14} weight="fill" aria-hidden="true" />
              ) : (
                <Play size={14} weight="fill" aria-hidden="true" />
              )}
            </motion.span>
          </AnimatePresence>
        </Button>
      )}
      {!props.full && (
        <Button
          variant="ghost"
          size="icon"
          data-testid="task-session-open-fullscreen"
          aria-label="Full screen"
          title="Full screen"
          onClick={props.onFull}
          className="text-text-muted transition-[color,scale] duration-300 hover:scale-110 hover:text-text active:scale-90"
        >
          <ArrowsOut size={14} aria-hidden="true" />
        </Button>
      )}
    </div>
  )
}

function FullScreen(props: { onClose: () => void; children: ReactNode }) {
  return (
    <div
      role="dialog"
      aria-label="Web Use replay"
      className="og-fade fixed inset-0 z-50 flex flex-col gap-2 overflow-auto bg-background/90 p-4 backdrop-blur-xl"
    >
      <Button
        variant="ghost"
        size="icon"
        aria-label="Close full screen"
        title="Close full screen"
        onClick={props.onClose}
        className="self-end text-text-muted hover:text-text"
      >
        <X size={16} aria-hidden="true" />
      </Button>
      {props.children}
    </div>
  )
}

/** Steps through the saved screens while playing, from where it is. */
function usePlaying(count: number, index: number, setPlace: (p: PlaybackPlace) => void) {
  const [playing, setPlaying] = useState(false)
  useEffect(() => {
    if (!playing) {
      return undefined
    }
    const timer = window.setTimeout(() => {
      if (index >= count - 1) {
        setPlaying(false)
      } else {
        setPlace({ reviewing: true, index: index + 1 })
      }
    }, REPLAY_STEP_MS)
    return () => window.clearTimeout(timer)
  }, [playing, index, count, setPlace])
  return [playing, setPlaying] as const
}

export function SessionPlayback(props: { frames: readonly TaskFrame[]; live: boolean }) {
  const { frames, live } = props
  const count = frames.length
  const [place, setPlace] = useState<PlaybackPlace>({
    reviewing: false,
    index: Math.max(count - 1, 0)
  })
  const [playing, setPlaying] = usePlaying(count, place.index, setPlace)
  const [full, setFull] = useState(false)
  const view = playbackView(place, count, live)
  const frame = view.selected === null ? frames.at(-1) : frames[view.selected]
  if (!frame && !live) {
    return null
  }
  const go = (next: PlaybackPlace) => {
    setPlaying(false)
    setPlace(next)
  }
  const play = () => {
    // From the live screen or the last saved one, a replay starts at the first.
    const fromStart = view.selected === null || place.index >= count - 1
    setPlace({ reviewing: true, index: fromStart && !playing ? 0 : place.index })
    setPlaying(!playing)
  }
  const body = (
    <div data-testid="task-session-playback" className="flex flex-col gap-1.5">
      <PlaybackHeader
        live={live}
        count={count}
        view={view}
        reviewing={place.reviewing}
        onBack={() => go(playbackBack(place, count, live))}
        onForward={() => go(playbackForward(place, count, live))}
      />
      {frame ? (
        <Frame
          frame={frame}
          label={
            view.selected === null
              ? 'Live view from this tab'
              : `Saved task screen ${view.selected + 1} of ${count}`
          }
        />
      ) : (
        // Planning and loading a local model can take a minute: show it is working, not done.
        <div aria-busy="true" className="flex flex-col gap-1.5">
          <Skeleton className="aspect-video w-full animate-pulse rounded-md [background:rgb(var(--og-rgb-text)/0.06)]" />
          <p
            data-testid="task-session-loading"
            className="flex items-center gap-1 text-meta text-text-muted"
          >
            <LoadingDots size="small" />
            <TextShimmer as="span" duration={1.6} className={SHIMMER}>
              Getting the first screen
            </TextShimmer>
          </p>
        </div>
      )}
      {frame && (
        <PlaybackBar
          label={frame.label}
          count={count}
          playing={playing}
          full={full}
          onPlay={play}
          onFull={() => setFull(true)}
        />
      )}
      {count > 1 && (
        <input
          type="range"
          data-testid="task-session-scrubber"
          aria-label="Step"
          min={0}
          max={count - 1}
          value={view.selected ?? count - 1}
          onChange={(e) => go({ reviewing: true, index: Number(e.target.value) })}
          className="min-w-0 accent-[var(--color-primary)]"
        />
      )}
    </div>
  )
  return full ? <FullScreen onClose={() => setFull(false)}>{body}</FullScreen> : body
}
