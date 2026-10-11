// God's suggested next step, shown as the composer's placeholder after a run; Tab takes it.
// Pure: the cleanup that decides whether a reply is usable.

/** A suggestion longer than this is not one instruction. */
export const MAX_SUGGESTION_CHARS = 90

/** The model's reply as one usable instruction, or null when it is not one. */
export function cleanSuggestion(raw: string): string | null {
  const line =
    raw
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l.length > 0) ?? ''
  const text = line
    .replace(/^(next( step)?|suggestion|try)\s*[:-]\s*/i, '')
    .replace(/^["'`*\-\s]+|["'`*\s]+$/g, '')
    .replace(/[.!]+$/, '')
    .trim()
  if (text.length < 3 || text.length > MAX_SUGGESTION_CHARS || /^none\b/i.test(text)) {
    return null
  }
  return text
}
