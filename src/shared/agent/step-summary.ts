// The one-line result under each agent step, worded as Off Grid AI Desktop's tool rows
// (ChatToolRows shortResult). Page-derived output is never echoed: a page could put anything
// in it, so those steps get a fixed line instead.

import type { AgentAction } from './tools'

const MAX = 140

const FIXED: Partial<Record<AgentAction['tool'], string>> = {
  read_page: 'Read the page.',
  navigate: 'Opened the page.',
  go_back: 'Went back.',
  search_chats: 'Found matching items.'
}

/** First line of a desktop tool's output, local paths masked, or a fixed line for JSON. */
function firstLine(output: string): string {
  const line = (output.split(/\r?\n/, 1)[0] ?? '')
    .replace(/^\s*error\s*:\s*/i, '')
    .replace(/\/(?:Users|home)\/\S+/g, '[local file]')
    .replace(/[A-Za-z]:\\\S+/g, '[local file]')
    .trim()
  if (!line || line.startsWith('{') || line.startsWith('[')) {
    return ''
  }
  return line.length > MAX ? `${line.slice(0, MAX - 3)}...` : line
}

export function stepSummary(
  action: AgentAction,
  outcome: { readonly ok: boolean; readonly output: string; readonly untrusted?: boolean }
): string {
  const echo = action.tool === 'desktop' && !outcome.untrusted
  if (!outcome.ok) {
    return (echo && firstLine(outcome.output)) || 'This step failed.'
  }
  if (echo) {
    return firstLine(outcome.output) || 'Result is ready.'
  }
  if (action.tool === 'desktop') {
    return 'Result is ready.'
  }
  return FIXED[action.tool] ?? 'Step finished.'
}
