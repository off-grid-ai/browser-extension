// Which of the desktop's tools an agent run is offered. Pure.
//
// The desktop already decides which tools are on: its Tools settings, its connectors. The run
// mirrors that list instead of guessing from the words of the task, and the model chooses.

import type { DesktopTool } from '../desktop/link'

/** A description longer than this costs prompt on every step. */
export const MAX_DESCRIPTION = 240

/** How a run may use the desktop. */
export interface DesktopToolOptions {
  /**
   * The run can hand a web task to the desktop's web_use in its own tab (a paired Pro desktop
   * and a tab to work in). Without it web_use would drive another browser, so it is left out,
   * and open_url steps aside for the run's own navigate.
   */
  readonly webUse?: boolean
}

function offered(tool: DesktopTool, options: DesktopToolOptions): boolean {
  if (options.webUse) return true
  return tool.name !== 'web_use' && tool.name !== 'open_url'
}

/** Every tool the desktop has on, descriptions capped. */
export function desktopToolsForRun(
  catalog: readonly DesktopTool[],
  options: DesktopToolOptions = {}
): DesktopTool[] {
  return catalog
    .filter((tool) => offered(tool, options))
    .map((tool) => ({
      ...tool,
      description:
        tool.description.length > MAX_DESCRIPTION
          ? `${tool.description.slice(0, MAX_DESCRIPTION - 3)}...`
          : tool.description
    }))
}

/** The user named a desktop task tool: the task is that tool's, so the run offers it alone. */
export const namesTaskTool = (task: string): boolean => /\b(web_use|computer_use)\b/.test(task)
