/**
 * Map Desktop machine codes through one copy table, with generic copy for unknown codes.
 * Keep non-empty Desktop sentences as text after prefix and whitespace cleanup, capped at 600.
 */
export const ERROR_COPY = {
  browser_chat_required: 'Update Off Grid AI Desktop to chat from the browser.',
  pro_required: 'The browser extension needs Off Grid AI Pro on the desktop.',
  tools_unavailable:
    'Off Grid AI Desktop has no tools for the browser yet. Update it to the latest version.',
  connectors_unavailable: 'No connectors are set up in Off Grid AI Desktop.',
  chat_unavailable: 'Chat is not available in Off Grid AI Desktop. Update Desktop and try again.',
  invalid: 'Desktop could not accept this request. Open the chat again and try again.',
  run_not_found: 'This chat run is no longer available. Open the chat again.',
  unauthorized: 'Pair this browser again or update Off Grid AI Desktop.'
} as const

export const GENERIC_DESKTOP_ERROR = 'Desktop could not finish the request.'

export function desktopErrorCopy(error: unknown): string {
  const message = error instanceof Error ? error.message : error
  if (typeof message !== 'string') {
    return GENERIC_DESKTOP_ERROR
  }
  const copy = message
    .trim()
    .replace(/^(?:(?:Error:|Error invoking remote method '[^']*':)(?:\s+|$))+/, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!copy) {
    return GENERIC_DESKTOP_ERROR
  }
  if (/^[a-z][a-z0-9_]*$/.test(copy)) {
    return Object.hasOwn(ERROR_COPY, copy)
      ? ERROR_COPY[copy as keyof typeof ERROR_COPY]
      : GENERIC_DESKTOP_ERROR
  }
  return copy.length > 600 ? `${copy.slice(0, 599)}…` : copy
}

/** A rejected pairing also covers Desktop versions without chat methods. */
export class Unauthorized extends Error {
  constructor() {
    super(ERROR_COPY.unauthorized)
  }
}

/** Keep other chat transports' copy while repairing empty messages at the parser boundary. */
export function eventErrorCopy(message: string, kind: string): string {
  return kind === 'desktop' || kind === 'aborted'
    ? desktopErrorCopy(message)
    : message.trim() || GENERIC_DESKTOP_ERROR
}
