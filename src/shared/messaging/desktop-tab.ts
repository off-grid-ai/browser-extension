import type { ChatMode } from './port'

/** Only Agent mode grants Desktop access to the chat's browser tab. */
export function desktopTabId(mode: ChatMode | undefined, tabId?: number): number | undefined {
  return mode === 'agent' ? tabId : undefined
}
