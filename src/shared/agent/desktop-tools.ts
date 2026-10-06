// Which of the desktop's tools an agent run is offered. Pure.
//
// Every native and connector tool on every step drowned a small model: it picked
// computer_use for a web task it was told to give web_use. As the desktop does for its own
// chat (tools ranked to the message, descriptions capped), the run gets the tools that fit.

import type { DesktopTool } from '../desktop/link'

/** Desktop tools offered per run, at most. */
export const MAX_DESKTOP_TOOLS = 6
/** A description longer than this costs prompt on every step. */
export const MAX_DESCRIPTION = 240

/** open_url opens the OS default browser without control; the agent's navigate does more. */
const NEVER = new Set(['open_url'])
/**
 * web_use drives a browser from the desktop. A run here is already in the browser, so its own
 * navigate and page tools do web tasks; offering web_use on every run made the model hand "go
 * to x.com" to the desktop. It is offered when the user names it.
 */
const ON_REQUEST = new Set(['web_use'])
/** computer_use drives the whole screen, so only when the task is about the computer. */
const COMPUTER = /computer[_ ]?use|\bscreen\b|\bdesktop\b|\bmy (computer|mac|pc|laptop)\b/i

/** Words too common to say a tool fits. */
const STOP = new Set(
  'with that this from into your have will what when then them they tool tools call goal task uses using page pages open text'.split(
    ' '
  )
)

const words = (text: string): Set<string> =>
  new Set((text.toLowerCase().match(/[a-z]{4,}/g) ?? []).filter((w) => !STOP.has(w)))

function relevance(tool: DesktopTool, task: Set<string>): number {
  let score = 0
  for (const w of words(`${tool.name.replace(/_/g, ' ')} ${tool.description}`)) {
    score += task.has(w) ? 1 : 0
  }
  return score
}

/** How a run may use the desktop. */
export interface DesktopToolOptions {
  /**
   * The run can hand a web task to the desktop's web_use in its own tab (a paired Pro desktop
   * and a tab to work in). web_use is then always offered, and the model decides: a web task
   * goes to it, a question or a plain request is answered here.
   */
  readonly webUse?: boolean
}

function allowed(tool: DesktopTool, task: string, options: DesktopToolOptions): boolean {
  const onRequest = ON_REQUEST.has(tool.name) && !options.webUse
  if (NEVER.has(tool.name) || (onRequest && !task.includes(tool.name))) {
    return false
  }
  return tool.name !== 'computer_use' || COMPUTER.test(task)
}

/** The tools for this task: any the user named, then the most relevant, descriptions capped. */
export function desktopToolsForTask(
  catalog: readonly DesktopTool[],
  task: string,
  options: DesktopToolOptions = {}
): DesktopTool[] {
  const taskWords = words(task)
  const named = (t: DesktopTool) =>
    task.includes(t.name) || (options.webUse === true && ON_REQUEST.has(t.name))
  const ranked = catalog
    .filter((t) => allowed(t, task, options))
    .map((tool, index) => ({
      tool,
      index,
      score: named(tool) ? Infinity : relevance(tool, taskWords)
    }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .filter((r) => r.score > 0)
    .slice(0, MAX_DESKTOP_TOOLS)
  return ranked.map(({ tool }) => ({
    ...tool,
    description:
      tool.description.length > MAX_DESCRIPTION
        ? `${tool.description.slice(0, MAX_DESCRIPTION - 3)}...`
        : tool.description
  }))
}

/** The user named a desktop task tool: the task is that tool's, so the run offers it alone. */
export const namesTaskTool = (task: string): boolean => /\b(web_use|computer_use)\b/.test(task)
