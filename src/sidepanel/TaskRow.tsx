// A desktop web task in the chat, as OGAM shows one (ToolMessages.tsx, the task card and its
// step replay): one row, "Using Web Use: goal" while it runs, with the tab's live view and Stop;
// "Web Use" once it settles, with a replay of each step's screen. The plan is not shown.

import { useEffect, useState } from 'react'
import { ArrowsOut, Desktop, Globe, Pause, Play, Stop, X } from '@phosphor-icons/react'
import { taskTitle, type TaskFrame, type TaskView } from '@shared/agent/task-view'
import { LiveDisclosure } from './LiveDisclosure'

/** How long each step's screen shows while the replay plays. */
const REPLAY_STEP_MS = 1200

export function TaskRow(props: {
  readonly task: TaskView
  readonly toolName?: string
  readonly frames: readonly TaskFrame[]
  /** The turn is still open: the task may still be running. */
  readonly live: boolean
  readonly ms?: number
  readonly onStop?: () => void
}) {
  const running = props.live && props.task.status === 'running'
  const took = !running && props.ms !== undefined ? ` (${Math.round(props.ms / 1000)}s)` : ''
  return (
    <div data-testid="task-chat-card">
      <LiveDisclosure
        live={running}
        testId={`tool-result-accordion-${props.toolName ?? 'web_use'}`}
        summary={
          <span className={`inline-flex items-center gap-1.5 ${running ? 'text-primary' : ''}`}>
            {props.toolName === 'computer_use' ? (
              <Desktop size={12} aria-hidden="true" />
            ) : (
              <Globe size={12} aria-hidden="true" />
            )}
            {taskTitle(running ? props.task : { ...props.task, status: 'done' }, props.toolName)}
            {took}
          </span>
        }
      >
        {running ? (
          <LiveView task={props.task} frame={props.frames.at(-1)} onStop={props.onStop} />
        ) : (
          <Replay task={props.task} frames={props.frames} />
        )}
      </LiveDisclosure>
    </div>
  )
}

function LiveView(props: {
  task: TaskView
  frame: TaskFrame | undefined
  onStop?: (() => void) | undefined
}) {
  return (
    <div data-testid="task-session-playback" className="flex flex-col gap-1.5">
      <span className="text-[10px] font-medium tracking-wide text-text-muted">LIVE VIEW</span>
      {props.frame ? (
        <Frame frame={props.frame} label="Live view from this tab" />
      ) : (
        <p className="text-meta text-text-muted">Waiting for the first step.</p>
      )}
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-meta text-text-secondary">
          {props.task.action || 'Starting.'}
        </span>
        {props.onStop && (
          <button
            type="button"
            data-testid="task-control-stop"
            onClick={props.onStop}
            className="inline-flex items-center gap-1 rounded-md border border-border-light px-2 py-0.5 text-meta text-text-secondary hover:text-text"
          >
            <Stop size={12} aria-hidden="true" /> Stop
          </button>
        )}
      </div>
    </div>
  )
}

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

/** The steps' screens, one at a time, with a scrubber, Play and full screen. */
function Replay(props: { task: TaskView; frames: readonly TaskFrame[] }) {
  const { frames } = props
  const [index, setIndex] = useState(Math.max(frames.length - 1, 0))
  const [playing, setPlaying] = useState(false)
  const [full, setFull] = useState(false)
  useEffect(() => {
    if (!playing) {
      return undefined
    }
    const timer = window.setTimeout(() => {
      if (index >= frames.length - 1) {
        setPlaying(false)
      } else {
        setIndex(index + 1)
      }
    }, REPLAY_STEP_MS)
    return () => window.clearTimeout(timer)
  }, [playing, index, frames.length])

  const frame = frames[index]
  if (!frame) {
    return <StepList steps={props.task.steps} />
  }
  const play = () => {
    if (index >= frames.length - 1) {
      setIndex(0)
    }
    setPlaying((p) => !p)
  }
  const body = (
    <div data-testid="task-session-playback" className="flex flex-col gap-1.5">
      <Frame frame={frame} label={`Saved task screen ${index + 1} of ${frames.length}`} />
      <div className="flex items-center justify-between gap-2 text-meta">
        <span className="text-text-muted">
          Step {index + 1} of {frames.length}
        </span>
        <span className="min-w-0 flex-1 truncate text-right text-text-secondary">
          {frame.label}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          data-testid="task-session-toggle"
          onClick={play}
          className="inline-flex items-center gap-1 rounded-md border border-border-light px-2 py-0.5 text-meta text-text-secondary hover:text-text"
        >
          {playing ? <Pause size={12} aria-hidden="true" /> : <Play size={12} aria-hidden="true" />}
          {playing ? 'Pause' : 'Play'}
        </button>
        <input
          type="range"
          data-testid="task-session-scrubber"
          aria-label="Step"
          min={0}
          max={frames.length - 1}
          value={index}
          onChange={(e) => {
            setPlaying(false)
            setIndex(Number(e.target.value))
          }}
          className="min-w-0 flex-1 accent-[var(--color-primary)]"
        />
        {!full && (
          <button
            type="button"
            data-testid="task-session-open-fullscreen"
            aria-label="Full screen"
            title="Full screen"
            onClick={() => setFull(true)}
            className="text-text-muted hover:text-text"
          >
            <ArrowsOut size={14} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  )
  return full ? (
    <div
      role="dialog"
      aria-label="Web Use replay"
      className="fixed inset-0 z-50 flex flex-col gap-2 overflow-auto bg-background p-4"
    >
      <button
        type="button"
        aria-label="Close full screen"
        onClick={() => setFull(false)}
        className="self-end text-text-muted hover:text-text"
      >
        <X size={16} aria-hidden="true" />
      </button>
      {body}
    </div>
  ) : (
    body
  )
}

/** With no screens (a restored chat, or a tab not in view), what it did, as text. */
function StepList({ steps }: { steps: readonly string[] }) {
  if (steps.length === 0) {
    return <p className="text-meta text-text-muted">No steps were recorded.</p>
  }
  return (
    <ol aria-label="Steps" className="ml-4 list-decimal text-meta text-text-secondary">
      {steps.map((s, i) => (
        <li key={i}>{s}</li>
      ))}
    </ol>
  )
}
