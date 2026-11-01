// The panel works on a selection as if it were the whole text: its fixes and rewrites have
// offsets in the selection. Before they go to the page they move to where the selection sits in
// the box, and "all of it" becomes "the selection". Pure.

import type { FieldChange } from './panel-contracts'
import type { Selected } from './selection'

export function inSpan(change: FieldChange, span: Selected | null | undefined): FieldChange {
  if (!span) {
    return change
  }
  const at = span.start
  switch (change.kind) {
    case 'span':
      return { ...change, start: change.start + at, end: change.end + at }
    case 'all':
      return {
        kind: 'span',
        start: span.start,
        end: span.end,
        expect: change.expect,
        text: change.text
      }
    default:
      return change.start !== undefined && change.end !== undefined
        ? { ...change, start: change.start + at, end: change.end + at }
        : { ...change, start: span.start, end: span.end }
  }
}
