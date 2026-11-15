// Undo and redo of Scribe's own fix, with the keys the person already uses. An editor with its
// own history (Gmail's) never hears about a fix typed by the extension, so its Cmd+Z skips it.
// While the last change in the box is Scribe's fix, Cmd/Ctrl+Z reverts it through the browser's
// own undo, falling back to typing the original back; Shift+Cmd+Z or Ctrl+Y puts it back. Any
// typing by the person hands the keys back to the page. Pure DOM, tested on jsdom.

import type { FieldAdapter } from './scribe-fields'

export type HistoryKey = 'undo' | 'redo'

interface KeyLike {
  readonly key: string
  readonly metaKey: boolean
  readonly ctrlKey: boolean
  readonly shiftKey: boolean
  readonly altKey: boolean
}

/** Undo or redo, by the platform's keys; null for every other key. */
export function historyKey(e: KeyLike, mac: boolean): HistoryKey | null {
  const command = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey
  const key = e.key.toLowerCase()
  if (!command || e.altKey) {
    return null
  }
  if (key === 'z') {
    return e.shiftKey ? 'redo' : 'undo'
  }
  return key === 'y' && !mac && !e.shiftKey ? 'redo' : null
}

export interface Fix {
  readonly field: FieldAdapter
  readonly start: number
  readonly before: string
  readonly after: string
}

function runHistory(command: HistoryKey): boolean {
  try {
    return document.execCommand(command)
  } catch {
    return false
  }
}

const sides = (fix: Fix, command: HistoryKey) =>
  command === 'undo' ? [fix.after, fix.before] : [fix.before, fix.after]

/** The box still holds what this undo or redo would replace. */
function canSwap(fix: Fix, command: HistoryKey): boolean {
  const [from] = sides(fix, command)
  return fix.field.text().slice(fix.start, fix.start + (from?.length ?? 0)) === from
}

/** Swap one side for the other at the fix's place, by the browser's history first. */
function swap(fix: Fix, command: HistoryKey): boolean {
  const [from = '', to = ''] = sides(fix, command)
  fix.field.el.focus()
  runHistory(command)
  if (fix.field.text().slice(fix.start, fix.start + to.length) === to) {
    return true
  }
  // The browser had nothing to undo here (or the page took it): type the change back instead.
  return fix.field.replace(fix.start, fix.start + from.length, to)
}

export function createFixHistory() {
  let last: Fix | null = null
  let undone: Fix | null = null
  return {
    /** A fix Scribe just applied. */
    record(fix: Fix): void {
      last = fix
      undone = null
    },
    /** The person typed: their next undo is the page's again. */
    forget(): void {
      last = null
      undone = null
    },
    /**
     * Undo or redo Scribe's last fix for this key, when the key is one and the fix is still the
     * last change in the focused box. True when the key was used, so the page must not act on it.
     */
    onKey(e: KeyboardEvent, mac: boolean): boolean {
      const command = historyKey(e, mac)
      const fix = command === 'undo' ? last : undone
      if (!command || !fix || !fix.field.el.contains(e.target as Node)) {
        return false
      }
      // The fixed word changed since: this undo is the page's.
      if (!canSwap(fix, command)) {
        last = null
        undone = null
        return false
      }
      e.preventDefault()
      e.stopImmediatePropagation()
      if (swap(fix, command)) {
        last = command === 'undo' ? null : fix
        undone = command === 'undo' ? fix : null
      }
      return true
    }
  }
}

export type FixHistory = ReturnType<typeof createFixHistory>
