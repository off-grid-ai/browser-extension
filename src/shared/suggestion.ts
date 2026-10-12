/** Maximum displayed suggestion length, including the ellipsis. */
export const MAX_SUGGESTION_DISPLAY_CHARS = 300

/** Desktop owns suggestion cleaning; only validate, trim, and cap for display here. */
export function suggestionForDisplay(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null
  }
  const text = raw.trim()
  if (!text) {
    return null
  }
  return text.length > MAX_SUGGESTION_DISPLAY_CHARS
    ? `${text.slice(0, MAX_SUGGESTION_DISPLAY_CHARS - 1)}…`
    : text
}
