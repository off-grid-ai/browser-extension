// The stub desktop's conversation list, persisted through the injected KeyValueStore.
//
// Same rules as the extension's library: validated on load (a bad conversation is dropped on
// its own, a bad record is an empty list), newest first, MAX_CHATS and MAX_LIBRARY_CHARS
// enforced on every write. First run seeds one desktop-origin demo conversation so the panel
// can show desktop chats merging in before real sync exists.

import { createSerialQueue } from './kv'
import {
  DesktopLinkError,
  type DesktopConversation,
  type KeyValueStore
} from '../../../src/shared/desktop/link'
import { capChats, parseConversation } from '../../../src/shared/desktop/merge'

export const STUB_CHATS_KEY = 'offgrid.desktop-stub.chats.v1'

/** Fixed so a re-seed (after the user clears storage) does not duplicate the demo chat. */
export const DEMO_CONVERSATION_ID = '00000000-0000-4000-8000-00000000d001'

interface StoredRecord {
  readonly version: 1
  readonly conversations: readonly DesktopConversation[]
}

const MINUTE = 60_000

export function demoConversation(now: number): DesktopConversation {
  return {
    id: DEMO_CONVERSATION_ID,
    title: 'Trip notes (from desktop, demo)',
    createdAt: now - 90 * MINUTE,
    updatedAt: now - 60 * MINUTE,
    origin: 'desktop',
    turns: [
      { role: 'user', content: 'Make a packing list for a two-day hike. This is a demo chat.' },
      {
        role: 'assistant',
        content:
          'Demo packing list: water (2 L per day), layers, rain shell, headlamp, first aid kit, map, snacks.'
      }
    ]
  }
}

function newestFirst(list: readonly DesktopConversation[]): DesktopConversation[] {
  return [...list].sort((a, b) => b.updatedAt - a.updatedAt)
}

/** Validate what came out of storage. Never throws. */
export function parseStoredChats(raw: unknown): DesktopConversation[] {
  if (typeof raw !== 'object' || raw === null) {
    return []
  }
  const v = raw as { version?: unknown; conversations?: unknown }
  if (v.version !== 1 || !Array.isArray(v.conversations)) {
    return []
  }
  const seen = new Set<string>()
  const out: DesktopConversation[] = []
  for (const c of v.conversations.map(parseConversation)) {
    if (c !== null && !seen.has(c.id)) {
      seen.add(c.id)
      out.push(c)
    }
  }
  return capChats(newestFirst(out))
}

export interface StubChats {
  list(): Promise<DesktopConversation[]>
  put(c: DesktopConversation): Promise<void>
  remove(id: string): Promise<void>
}

export function createStubChats(store: KeyValueStore, now: () => number): StubChats {
  const serial = createSerialQueue()

  async function load(): Promise<DesktopConversation[]> {
    const raw = await store.get(STUB_CHATS_KEY)
    if (raw !== undefined) {
      return parseStoredChats(raw)
    }
    const seeded = [demoConversation(now())]
    await save(seeded)
    return seeded
  }

  function save(conversations: readonly DesktopConversation[]): Promise<void> {
    const record: StoredRecord = { version: 1, conversations }
    return store.set(STUB_CHATS_KEY, record)
  }

  return {
    list: () => serial(load),
    put: (c) =>
      serial(async () => {
        const clean = parseConversation(c)
        if (clean === null) {
          throw new DesktopLinkError('invalid', 'Conversation failed validation.')
        }
        const rest = (await load()).filter((x) => x.id !== clean.id)
        await save(capChats(newestFirst([clean, ...rest])))
      }),
    remove: (id) =>
      serial(async () => {
        const all = await load()
        const rest = all.filter((x) => x.id !== id)
        if (rest.length !== all.length) {
          await save(rest)
        }
      })
  }
}
