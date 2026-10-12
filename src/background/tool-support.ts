// Desktop owns tool routing and model adaptation. No probe inference runs in the browser.
import { desktop } from './desktop'
import type { ToolSupport } from '@shared/agent/probe'

export async function probeToolSupport(_model: string): Promise<ToolSupport> {
  const text = await desktop.settings('text')
  return text?.availability?.agent === true ? 'yes' : 'no'
}
