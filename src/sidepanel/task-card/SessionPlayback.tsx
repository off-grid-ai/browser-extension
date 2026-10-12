// The task's screen, as mobile's session playback: the live screen while the task is in hand,
// with Back into every saved screen and Forward to live again; a replay with Play, a scrubber and
// full screen once it settles, or while looking back. The navigation rules are task-view.ts.

import { useEffect, useState, type ReactNode } from 'react'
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

/** How long each step's screen shows while the replay plays. */
const REPLAY_STEP_MS = 1200
const NAV_BUTTON = 'text-text-muted hover:text-text disabled:opacity-30'

function Frame(props: { frame: TaskFrame; label: string }) {
  const { at } = props.frame
  return (
    <div
      data-testid="task-session-frame"
      className="relative overflow-hidden rounded-md border border-border-light"
    >
      <img src={props.frame.image} alt={props.label} className="block w-full" />
      {at && (
        <span
          data-testid="task-session-cursor"
          aria-hidden="true"
          className="absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-primary"
          style={{ left: `${at.x * 100}%`, top: `${at.y * 100}%` }}
        />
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
      <span className="text-[10px] font-medium tracking-wide text-text-muted">
        {props.live ? 'LIVE VIEW' : 'SESSION REPLAY'}
      </span>
      <span className="flex-1" />
      {props.count > 0 && (
        <>
          <button
            type="button"
            data-testid="task-session-previous"
            aria-label="Show previous task step"
            disabled={!props.view.canBack}
            onClick={props.onBack}
            className={NAV_BUTTON}
          >
            <CaretLeft size={13} aria-hidden="true" />
          </button>
          <span className="text-meta text-text-muted">{props.view.label}</span>
          <button
            type="button"
            data-testid="task-session-next"
            aria-label={props.live && props.reviewing ? 'Back to live' : 'Show next task step'}
            disabled={!props.view.canForward}
            onClick={props.onForward}
            className={NAV_BUTTON}
          >
            <CaretRight size={13} aria-hidden="true" />
          </button>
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
        <button
          type="button"
          data-testid="task-session-toggle"
          onClick={props.onPlay}
          className="inline-flex items-center gap-1 rounded-md border border-border-light px-2 py-0.5 text-meta text-text-secondary hover:text-text"
        >
          {props.playing ? (
            <Pause size={12} aria-hidden="true" />
          ) : (
            <Play size={12} aria-hidden="true" />
          )}
          {props.playing ? 'Pause' : 'Play'}
        </button>
      )}
      {!props.full && (
        <button
          type="button"
          data-testid="task-session-open-fullscreen"
          aria-label="Full screen"
          title="Full screen"
          onClick={props.onFull}
          className="text-text-muted hover:text-text"
        >
          <ArrowsOut size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  )
}

function FullScreen(props: { onClose: () => void; children: ReactNode }) {
  return (
    <div
      role="dialog"
      aria-label="Web Use replay"
      className="fixed inset-0 z-50 flex flex-col gap-2 overflow-auto bg-background p-4"
    >
      <button
        type="button"
        aria-label="Close full screen"
        onClick={props.onClose}
        className="self-end text-text-muted hover:text-text"
      >
        <X size={16} aria-hidden="true" />
      </button>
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
        <p
          data-testid="task-session-loading"
          className="flex items-center gap-1 text-meta text-text-muted"
        >
          <LoadingDots size="small" />
          Getting the first screen
        </p>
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
