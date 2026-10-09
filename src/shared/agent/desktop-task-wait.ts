// Waiting on a desktop task the agent started. Pure; the worker supplies the calls.
//
// web_use and computer_use answer "started" at once and run for minutes on the desktop, which
// posts the result to its own chat. Without waiting, the agent ends knowing only that the task
// began. The desktop reports this browser's latest task (tasks.latest); the agent polls it until
// the task ends, needs the user, or the run is stopped, and a stopped run stops its task.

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
  /** Stops this task on the desktop; absent when the task cannot be identified as this run's. */
  stop?(): Promise<boolean>
}

/** What running one desktop tool needs from the worker. */
export interface DesktopToolDeps extends Omit<TaskWaitDeps, 'latest' | 'stop'> {
  runTool(
    name: string,
    args: Record<string, unknown>
  ): Promise<{ readonly ok: boolean; readonly output: string; readonly taskId?: string }>
  latest(
    since: number,
    taskId?: string
  ): Promise<{ readonly status: string; readonly summary: string } | null>
  /** The desktop's tasks.stop for one task; resolves once it answers. */
  stop(taskId: string): Promise<boolean>
}

/**
 * One desktop tool call, behind the desktop's own approval rules. A task tool answers "started"
 * at once, so this waits for the task's result. A stopped run stops its task on the desktop too,
 * by the id the desktop gave it, even when Stop came while the desktop was still accepting it.
 * Without an id (an older desktop) nothing is stopped: another run's task is never this one's.
 */
export async function runDesktopTool(
  deps: DesktopToolDeps,
  name: string,
  args: Record<string, unknown>
): Promise<{ readonly ok: boolean; readonly output: string }> {
  // A little before now: the desktop may stamp the task as it accepts the call.
  const since = deps.now() - 5000
  const run = await deps.runTool(name, args)
  if (!run.ok || !TASK_TOOLS.has(name)) {
    return { ok: run.ok, output: run.output }
  }
  const { taskId } = run
  const output = await awaitDesktopTask(
    {
      latest: () => deps.latest(since, taskId),
      sleep: (ms) => deps.sleep(ms),
      aborted: () => deps.aborted(),
      now: () => deps.now(),
      ...(taskId ? { stop: () => deps.stop(taskId) } : {})
    },
    run.output
  )
  return { ok: true, output }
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
  if (!deps.aborted()) {
    return `${started}\nStill running on the desktop after 30 minutes; its result will appear in the desktop's chat.`
  }
  if (!deps.stop) {
    return `${started}\nStopped waiting; the task may still be running on the desktop.`
  }
  return (await deps.stop().catch(() => false))
    ? `${started}\nThe desktop task was stopped.`
    : `${started}\nAsked the desktop to stop the task; it did not confirm.`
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
