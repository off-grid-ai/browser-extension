// The task card's details below its screen, as mobile's task card has them: what it is doing or
// needs from the user (with the vault offer at a sign-up form) and Desktop's controls, then the
// plan and every step it took.
//
// The status cross-fades as it changes, controls give under a press (Continue, when it is the next
// thing to do, glows), the phase in hand breathes, and steps arrive in sequence.

import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { LiveStatus } from '@offgrid/operator-ui/operator/presence'
import {
  CaretDown,
  CaretUp,
  HandGrabbing,
  Pause,
  Play,
  Stop,
  type Icon
} from '@phosphor-icons/react'
import {
  planRows,
  taskRowControls,
  taskRowStatus,
  type PlanState,
  type TaskControlIntent,
  type TaskView
} from '@shared/agent/task-view'
import { LoadingDots } from '@/ui/LoadingDots'
import { Button } from '../Button'
import { VaultFillOffer } from '../vault/VaultFillOffer'
import { EASE, ICON_SHAPE, PRESS, SPRING, SWAP, staggered } from '../chat-motion'

const CONTROL_ICONS: Record<TaskControlIntent, Icon> = {
  pause: Pause,
  resume: Play,
  stop: Stop,
  takeover: HandGrabbing
}

export /** What it is doing or needs from the user, the vault offer at a sign-up form, and controls. */
function TaskInHand(props: { task: TaskView; onControl: (intent: TaskControlIntent) => void }) {
  const needsYou = props.task.status === 'waiting'
  return (
    <div className="flex flex-col gap-1.5">
      <p
        data-testid="task-status"
        className={
          needsYou
            ? 'rounded-md border border-primary/40 bg-primary/[0.06] px-2 py-1 text-meta text-text'
            : 'flex items-center gap-1 text-meta text-text-secondary'
        }
      >
        {props.task.status === 'running' && <LoadingDots size="small" />}
        <LiveStatus as="span" travel="across" className="min-h-0 text-meta text-inherit">
          {taskRowStatus(props.task)}
        </LiveStatus>
      </p>
      {needsYou && <VaultFillOffer />}
      <div className="flex flex-wrap items-center gap-1.5">
        {taskRowControls(props.task).map(({ intent, label }) => {
          const ControlIcon = CONTROL_ICONS[intent]
          // Continue after a step the user did is the one thing to press next.
          const primary = intent === 'resume' && needsYou
          return (
            <motion.button
              key={intent}
              layout
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              whileTap={PRESS}
              transition={SPRING}
              type="button"
              data-testid={`task-control-${intent}`}
              aria-label={label}
              title={label}
              onClick={() => props.onControl(intent)}
              className={`group ${ICON_SHAPE} ${
                primary
                  ? 'bg-primary text-background shadow-[0_0_18px_-6px_rgb(var(--og-rgb-primary)/0.9)] hover:bg-primary-light'
                  : 'border border-border-light text-text-secondary hover:border-text-disabled hover:bg-surface-light hover:text-text'
              }`}
            >
              <ControlIcon
                size={14}
                weight={intent === 'stop' || primary ? 'fill' : 'regular'}
                aria-hidden="true"
                className="transition-[scale] duration-300 group-hover:scale-110"
              />
            </motion.button>
          )
        })}
      </div>
    </div>
  )
}

const PLAN_STATE_LABEL: Record<PlanState, string> = { done: 'DONE', now: 'NOW', next: 'NEXT' }

/** The task's plan, as mobile shows it: each phase done, in hand now, or next. */
export function Plan({ task }: { task: TaskView }) {
  const rows = planRows(task)
  if (rows.length === 0) {
    return null
  }
  return (
    <div data-testid="task-plan" className="flex flex-col gap-0.5">
      <span className="text-label font-medium tracking-wide text-text-muted">PLAN</span>
      <ol className="flex flex-col gap-0.5">
        {rows.map((row, i) => (
          <motion.li
            key={i}
            initial={{ opacity: 0, x: -4 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.3, ease: EASE, delay: staggered(i) }}
            className="flex items-baseline gap-2 text-meta"
          >
            <span
              className={row.state === 'now' ? 'animate-pulse text-primary' : 'text-text-muted'}
            >
              {i + 1}
            </span>
            <span
              className={`min-w-0 flex-1 ${row.state === 'done' ? 'text-text-muted' : 'text-text'}`}
            >
              {row.title}
            </span>
            <span
              className={`text-label tracking-wide ${row.state === 'now' ? 'text-primary' : 'text-text-muted'}`}
            >
              {PLAN_STATE_LABEL[row.state]}
            </span>
          </motion.li>
        ))}
      </ol>
    </div>
  )
}

/** Every step it took, folded to the newest, as mobile's Activity. */
export function Activity({ steps }: { steps: readonly string[] }) {
  const [open, setOpen] = useState(false)
  if (steps.length === 0) {
    return null
  }
  return (
    <div data-testid="task-activity" className="flex flex-col gap-1">
      <Button
        variant="ghost"
        data-testid="task-activity-disclosure"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex min-w-0 items-center gap-1.5 text-left text-meta text-text-secondary hover:text-text"
      >
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span key={open ? 'up' : 'down'} className="grid" {...SWAP}>
            {open ? (
              <CaretUp size={11} aria-hidden="true" />
            ) : (
              <CaretDown size={11} aria-hidden="true" />
            )}
          </motion.span>
        </AnimatePresence>
        <span>Activity</span>
        <span className="text-text-muted">{steps.length}</span>
        {!open && <span className="min-w-0 flex-1 truncate text-text-muted">{steps.at(-1)}</span>}
      </Button>
      {open && (
        <ol aria-label="Steps" className="ml-4 list-decimal text-meta text-text-secondary">
          {steps.map((step, i) => (
            <motion.li
              key={i}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, ease: EASE, delay: staggered(i) }}
            >
              {step}
            </motion.li>
          ))}
        </ol>
      )}
    </div>
  )
}
