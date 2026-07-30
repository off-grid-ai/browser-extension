// Conversation persistence — the browser.storage half.
//
// A shell: the validation and capping live in shared/chat/persisted.ts and are unit tested.
// Excluded from coverage. `storage.local` rather than `storage.session` so a conversation
// survives a browser restart, which is what a user expects of a chat they were mid-way
// through.

import browser from 'webextension-polyfill'
import {
  CONVERSATION_KEY,
  fromPersisted,
  toPersisted,
  type PersistedTurn
} from '@shared/chat/persisted'

export async function loadConversation(): Promise<PersistedTurn[]> {
  try {
    const stored = await browser.storage.local.get(CONVERSATION_KEY)
    return fromPersisted(stored[CONVERSATION_KEY]) ?? []
  } catch {
    // A storage failure must never stop the panel from opening. An empty transcript is a
    // usable state; a blank panel that never renders is not.
    return []
  }
}

export async function saveConversation(turns: readonly PersistedTurn[]): Promise<void> {
  try {
    await browser.storage.local.set({
      [CONVERSATION_KEY]: toPersisted(turns, Date.now())
    })
  } catch {
    // Quota or a closing context. Losing persistence is not worth surfacing an error over.
  }
}

export async function clearConversation(): Promise<void> {
  try {
    await browser.storage.local.remove(CONVERSATION_KEY)
  } catch {
    // Same reasoning as above.
  }
}
