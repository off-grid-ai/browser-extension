/** Desktop codes have one copy table. Unknown details never become user copy. */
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

export const DESKTOP_SENTENCES = [
  'The reply is too long.',
  'This chat changed in Desktop. Open it again before you send.',
  'Desktop is busy. Wait for a run to finish.',
  'This chat is already running.',
  'Generate one image per request.',
  'The browser task stopped before it finished.',
  'Stopped.',
  GENERIC_DESKTOP_ERROR,
  'Desktop could not save the answer.'
] as const

export function desktopErrorCopy(error: unknown): string {
  const message = error instanceof Error ? error.message : error
  if (typeof message !== 'string') {
    return GENERIC_DESKTOP_ERROR
  }
  if (Object.hasOwn(ERROR_COPY, message)) {
    return ERROR_COPY[message as keyof typeof ERROR_COPY]
  }
  const known = [...Object.values(ERROR_COPY), ...DESKTOP_SENTENCES]
  return known.some((copy) => copy === message) ? message : GENERIC_DESKTOP_ERROR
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
