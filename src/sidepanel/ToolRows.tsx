// What the agent did, laid out like Off Grid AI Desktop's tool rows (ChatToolRows): a timeline
// line, a status mark per step, the step, its one-line result, and "120 ms · complete". The
// rows sit under "Working", open while live, and fold under how the work ended once it settles.

//
// Each step joins the timeline with a rise; its mark springs from running to done or failed.

import { Check, Circle, X } from '@phosphor-icons/react'
import { AnimatePresence, motion } from 'motion/react'
import { TextMorph } from '@offgrid/operator-ui/operator/motion/text-morph'
import { TextShimmer } from '@offgrid/operator-ui/operator/text-shimmer'
import { EASE, SHIMMER, SWAP } from './chat-motion'
import type { AgentStep } from './chat-state'
import { LiveDisclosure } from './LiveDisclosure'
import { WORK_LABEL, type WorkState } from './work-state'

const STATUS_WORD: Record<AgentStep['status'], string> = {
  running: 'running',
  done: 'complete',
  failed: 'failed'
}

function StatusMark({ status }: { status: AgentStep['status'] }) {
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.span key={status} className="grid" {...SWAP}>
        <Mark status={status} />
      </motion.span>
    </AnimatePresence>
  )
}

function Mark({ status }: { status: AgentStep['status'] }) {
  if (status === 'done') {
    return <Check size={12} className="text-primary" aria-hidden="true" />
  }
  if (status === 'failed') {
    return <X size={12} className="text-text-muted" aria-hidden="true" />
  }
  return (
    <Circle size={10} weight="fill" className="animate-pulse text-primary" aria-hidden="true" />
  )
}

export function ToolRows(props: { steps: readonly AgentStep[]; state: WorkState }) {
  return (
    <LiveDisclosure
      live={props.state === 'working'}
      summary={
        props.state === 'working' ? (
          <TextShimmer as="span" duration={1.6} className={SHIMMER}>
            {WORK_LABEL.working}
          </TextShimmer>
        ) : (
          <TextMorph as="span">{WORK_LABEL[props.state]}</TextMorph>
        )
      }
    >
      <Rows steps={props.steps} />
    </LiveDisclosure>
  )
}

function Rows({ steps }: { steps: readonly AgentStep[] }) {
  return (
    <ol aria-label="Tool calls" className="mb-1 ml-1 border-l border-border-light">
      {steps.map((step) => (
        <motion.li
          key={step.id}
          aria-label={`${step.label}, ${STATUS_WORD[step.status]}`}
          aria-busy={step.status === 'running'}
          initial={{ opacity: 0, x: -6 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.35, ease: EASE }}
          className="relative pb-2 pl-4 last:pb-0"
        >
          <span className="absolute -left-1.5 top-1 flex h-3 w-3 items-center justify-center rounded-full bg-background">
            <StatusMark status={step.status} />
          </span>
          <div className="flex items-start gap-2">
            <span className="min-w-0 flex-1">
              <span className="block text-meta text-text-secondary">{step.label}</span>
              <span className="mt-0.5 block text-[10px] leading-relaxed text-text-muted">
                {step.summary ?? (step.status === 'running' ? 'In progress.' : 'Step finished.')}
              </span>
            </span>
            <span className="shrink-0 text-[9px] tabular-nums text-text-muted">
              {step.ms !== undefined ? `${Math.round(step.ms)} ms · ` : ''}
              {STATUS_WORD[step.status]}
            </span>
          </div>
        </motion.li>
      ))}
    </ol>
  )
}
