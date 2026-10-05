// Waiting on a desktop task the agent started. Pure; the worker supplies the calls.
//
// web_use and computer_use answer "started" at once and run for minutes on the desktop, which
// posts the result to its own chat. Without waiting, the agent ends knowing only that the task
// began. The desktop reports this browser's latest task (tasks.latest); the agent polls it until
// the task ends, needs the user, or the run is stopped.

/** Desktop tools that start a long task instead of answering. */
export const TASK_TOOLS: ReadonlySet<string> = new Set(['web_use', 'computer_use'])

/** How often to ask, and for how long before handing back what is known. */
export const TASK_POLL_MS = 3000
export const TASK_WAIT_MS = 30 * 60 * 1000

export interface TaskWaitDeps {
  latest(): Promise<{ readonly status: string; readonly summary: string } | null>
  sleep(ms: number): Promise<void>
  aborted(): boolean
  now(): number
}

/** The final tool output for a started task, once it ends or the wait gives up. */
export async function awaitDesktopTask(deps: TaskWaitDeps, started: string): Promise<string> {
  const deadline = deps.now() + TASK_WAIT_MS
  while (!deps.aborted() && deps.now() < deadline) {
    const task = await deps.latest()
    const outcome = task ? outcomeOf(task) : null
    if (outcome) {
      return outcome
    }
    await deps.sleep(TASK_POLL_MS)
  }
  return deps.aborted()
    ? `${started}\nStopped waiting; the task may still be running on the desktop.`
    : `${started}\nStill running on the desktop after 30 minutes; its result will appear in the desktop's chat.`
}

function outcomeOf(task: { readonly status: string; readonly summary: string }): string | null {
  const summary = task.summary.trim() || 'No summary was given.'
  switch (task.status) {
    case 'done':
      return `The desktop task finished: ${summary}`
    case 'failed':
    case 'stopped':
      return `The desktop task did not finish (${task.status}): ${summary}`
    case 'waiting':
      return `The desktop task is waiting for the user in Off Grid AI Desktop: ${summary}`
    default:
      return null
  }
}
