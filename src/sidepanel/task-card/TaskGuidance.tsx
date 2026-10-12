// Mobile's "Guide this task": a detail or a correction for the running task ("I finished the
// CAPTCHA", "Use the email sign-up, not Google"). Desktop uses it once, for the next decision,
// and never stores the text; its answer shows below.

import { useState, type FormEvent } from 'react'
import { PaperPlaneRight } from '@phosphor-icons/react'
import { TASK_GUIDE_MAX_CHARS, type TaskGuidanceResult } from '@shared/agent/task-view'

export function TaskGuidance(props: {
  onGuide: (text: string) => void
  result?: TaskGuidanceResult
}) {
  const [text, setText] = useState('')
  const [sent, setSent] = useState(false)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!text.trim()) {
      return
    }
    props.onGuide(text.trim())
    setText('')
    setSent(true)
  }
  const answer = !sent
    ? null
    : !props.result
      ? 'Sending to the task.'
      : props.result.accepted
        ? 'The task uses this for its next step.'
        : props.result.reason || 'The task did not take this.'
  return (
    <form onSubmit={submit} className="flex flex-col gap-1" data-testid="task-guidance">
      <span className="text-[10px] font-medium tracking-wide text-text-muted">GUIDE THIS TASK</span>
      <div className="flex items-center gap-1 rounded-md border border-border-light px-2 py-1">
        <input
          aria-label="Task guidance"
          data-testid="task-guidance-input"
          value={text}
          maxLength={TASK_GUIDE_MAX_CHARS}
          onChange={(e) => setText(e.target.value)}
          placeholder="Add a detail or correct the task"
          className="min-w-0 flex-1 bg-transparent text-meta text-text outline-none placeholder:text-text-muted"
        />
        <button
          type="submit"
          aria-label="Send guidance"
          data-testid="task-guidance-send"
          disabled={!text.trim()}
          className="text-text-muted hover:text-text disabled:opacity-30"
        >
          <PaperPlaneRight size={13} aria-hidden="true" />
        </button>
      </div>
      {answer && (
        <p role="status" className="text-meta text-text-secondary">
          {answer}
        </p>
      )}
    </form>
  )
}
