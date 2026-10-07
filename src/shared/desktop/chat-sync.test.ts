import { describe, expect, it } from 'vitest'
import { LIBRARY_KEY, parseLibrary, type ChatLibrary } from '../chat/library'
import type { PersistedTurn } from '../chat/persisted'
import { exclusive, type Exclusive } from '../storage/lock'
import { DesktopLinkError, type DesktopConversation } from './link'
import { DELETED_KEY, ORIGINS_KEY, parseDeleted } from './merge'
import {
  applyLibraryChange,
  createChatSync,
  parseLibraryChange,
  type ChatStore,
  type LibraryChange
} from './chat-sync'

const question: PersistedTurn = { role: 'user', content: 'What is synthetic data?' }
const answer: PersistedTurn = { role: 'assistant', content: 'Data made up for tests.' }

const library = (...chats: Array<{ id: string; turns: PersistedTurn[]; at: number }>) => ({
  version: 2 as const,
  chats: chats.map((c) => ({
    id: c.id,
    title: c.id,
    createdAt: 1,
    updatedAt: c.at,
    turns: c.turns
  }))
})

/** browser.storage.local in memory. `holdNextRead` parks the next read after it has read. */
function memoryStore(initial: Record<string, unknown>) {
  const data = new Map(Object.entries(structuredClone(initial)))
  let hold: { reached: () => void; release: Promise<void> } | null = null
  const store: ChatStore = {
    async get(keys) {
      const snapshot = Object.fromEntries(
        keys.filter((k) => data.has(k)).map((k) => [k, structuredClone(data.get(k))])
      )
      if (hold) {
        const h = hold
        hold = null
        h.reached()
        await h.release
      }
      return snapshot
    },
    async set(items) {
      for (const [k, v] of Object.entries(items)) {
        data.set(k, structuredClone(v))
      }
    }
  }
  return {
    store,
    library: (): ChatLibrary => parseLibrary(data.get(LIBRARY_KEY)),
    deleted: () => parseDeleted(data.get(DELETED_KEY)),
    origins: () => data.get(ORIGINS_KEY),
    /** Everything stored but the library, to carry into a later setup. */
    raw: () => Object.fromEntries([...data].filter(([k]) => k !== LIBRARY_KEY)),
    /** Resolves once the next read has taken its copy; call `release` to let it return. */
    holdNextRead() {
      let release!: () => void
      const released = new Promise<void>((r) => (release = r))
      const reached = new Promise<void>((r) => (hold = { reached: r, release: released }))
      return { reached, release }
    }
  }
}

function fakeDesktop(remote: DesktopConversation[] = [], paired = true) {
  const puts: DesktopConversation[] = []
  const deletes: string[] = []
  let beforeList: () => void = () => undefined
  return {
    puts,
    deletes,
    onList: (f: () => void) => (beforeList = f),
    link: {
      state: async () => ({ mode: 'sync' as const, paired, deviceName: 'b', desktopName: 'D' }),
      listConversations: async () => {
        beforeList()
        return remote
      },
      putConversation: async (c: DesktopConversation) => void puts.push(c),
      deleteConversation: async (id: string) => void deletes.push(id)
    }
  }
}

function setup(
  initial: Record<string, unknown>,
  desk = fakeDesktop(),
  lock: Exclusive = exclusive()
) {
  const mem = memoryStore(initial)
  return { mem, desk, sync: createChatSync({ store: mem.store, desktop: desk.link, lock }) }
}

describe('chat sync and library changes', () => {
  it('keeps an answer saved while a sync was between its read and its write', async () => {
    const { mem, desk, sync } = setup({
      [LIBRARY_KEY]: library({ id: 'chat-1', turns: [question], at: 10 })
    })
    let held!: { reached: Promise<void>; release: () => void }
    // The desktop has answered; the sync is about to read the library.
    desk.onList(() => (held = mem.holdNextRead()))
    const pulling = sync.pull()
    await new Promise((r) => setTimeout(r, 0))
    await held.reached

    const save: LibraryChange = { kind: 'save', id: 'chat-1', turns: [question, answer], at: 20 }
    const saving = sync.change(save)
    held.release()
    await Promise.all([pulling, saving])
    await sync.share(save)

    expect(mem.library().chats.find((c) => c.id === 'chat-1')?.turns).toEqual([question, answer])
    const sent = desk.puts.filter((c) => c.id === 'chat-1')
    expect(sent.at(-1)?.turns.map((t) => t.content)).toEqual([question.content, answer.content])
  })

  it('merges the desktop list in and sends what it lacks', async () => {
    const { mem, desk, sync } = setup(
      { [LIBRARY_KEY]: library({ id: 'local-1', turns: [question], at: 10 }) },
      fakeDesktop([
        {
          id: 'desk-1',
          title: 'From the desktop',
          createdAt: 1,
          updatedAt: 30,
          origin: 'desktop',
          turns: [question]
        }
      ])
    )
    const pulled = await sync.pull()
    expect(pulled.library.chats.map((c) => c.id)).toEqual(['desk-1', 'local-1'])
    expect(pulled.origins).toEqual({ 'desk-1': 'desktop', 'local-1': 'browser' })
    expect(mem.origins()).toEqual(pulled.origins)
    expect(desk.puts.map((c) => c.id)).toEqual(['local-1'])
  })

  it('without a desktop, a pull is the local library and nothing is sent', async () => {
    const { desk, sync } = setup(
      { [LIBRARY_KEY]: library({ id: 'local-1', turns: [question], at: 10 }) },
      fakeDesktop([], false)
    )
    expect((await sync.pull()).library.chats.map((c) => c.id)).toEqual(['local-1'])
    expect(await sync.share({ kind: 'rename', id: 'local-1', title: 'Renamed', at: 30 })).toBe(
      false
    )
    expect(desk.puts).toEqual([])
  })

  it('a delete is remembered, applied, and sent; a deleted chat is never sent', async () => {
    const { mem, desk, sync } = setup({
      [LIBRARY_KEY]: library(
        { id: 'keep', turns: [question], at: 10 },
        { id: 'gone', turns: [question], at: 5 }
      )
    })
    const remove: LibraryChange = { kind: 'remove', id: 'gone' }
    expect((await sync.change(remove)).chats.map((c) => c.id)).toEqual(['keep'])
    expect(mem.deleted()).toEqual({ hidden: ['gone'], pending: ['gone'] })
    expect(await sync.share(remove)).toBe(true)
    expect(desk.deletes).toEqual(['gone'])
    expect(mem.deleted()).toEqual({ hidden: ['gone'], pending: [] })
    expect(await sync.share({ kind: 'rename', id: 'gone', title: 'Back?', at: 30 })).toBe(false)
    expect(desk.puts).toEqual([])
  })

  it('clearing keeps the desktop copies and stops them syncing back', async () => {
    const { mem, sync } = setup({
      [LIBRARY_KEY]: library({ id: 'a', turns: [question], at: 10 })
    })
    const clear: LibraryChange = { kind: 'clear' }
    expect((await sync.change(clear)).chats).toEqual([])
    expect(mem.deleted()).toEqual({ hidden: ['a'], pending: [] })
    expect(await sync.share(clear)).toBe(false)
  })
})

describe('a delete while an upload is on its way', () => {
  it('lands after the upload, so the upload cannot bring the chat back on the desktop', async () => {
    const desk = fakeDesktop()
    const onDesktop = new Set<string>()
    let releasePut!: () => void
    const putHeld = new Promise<void>((r) => (releasePut = r))
    let putStarted!: () => void
    const putReached = new Promise<void>((r) => (putStarted = r))
    desk.link.putConversation = async (c) => {
      putStarted()
      await putHeld
      onDesktop.add(c.id)
    }
    desk.link.deleteConversation = async (id) => void onDesktop.delete(id)
    const { mem, sync } = setup(
      { [LIBRARY_KEY]: library({ id: 'chat-d', turns: [question], at: 10 }) },
      desk
    )
    const save: LibraryChange = { kind: 'save', id: 'chat-d', turns: [question, answer], at: 20 }
    await sync.change(save)
    const uploading = sync.share(save)
    await putReached

    const remove: LibraryChange = { kind: 'remove', id: 'chat-d' }
    await sync.change(remove)
    const deleting = sync.share(remove)
    await new Promise((r) => setTimeout(r, 0))
    releasePut()
    await Promise.allSettled([uploading, deleting])

    expect(onDesktop.has('chat-d')).toBe(false)
    expect(mem.deleted().pending).toEqual([])
  })
})

describe('an edit the desktop refuses', () => {
  it('stays local, is sent again, and is not overwritten by a newer desktop copy', async () => {
    const edited: PersistedTurn = { role: 'user', content: 'What is synthetic data, briefly?' }
    const desktopCopy = (updatedAt: number, extra: PersistedTurn[] = []): DesktopConversation => ({
      id: 'chat-e',
      title: 'chat-e',
      createdAt: 1,
      updatedAt,
      origin: 'browser',
      turns: [question, answer, ...extra]
    })
    const desk = fakeDesktop([desktopCopy(90)])
    let refuse = true
    const put = desk.link.putConversation
    desk.link.putConversation = async (c) => {
      if (refuse) {
        throw new DesktopLinkError('conflict', 'conflict')
      }
      return put(c)
    }
    const { mem, sync } = setup(
      { [LIBRARY_KEY]: library({ id: 'chat-e', turns: [edited], at: 100 }) },
      desk
    )
    await sync.pull()
    expect(mem.library().chats[0]?.turns).toEqual([edited])

    // The chat goes on on the desktop: its copy is now newer than the refused edit.
    const later = setup(
      { [LIBRARY_KEY]: mem.library(), ...mem.raw() },
      fakeDesktop([desktopCopy(120, [{ role: 'user', content: 'Desktop follow-up' }])])
    )
    later.desk.link.putConversation = desk.link.putConversation
    await later.sync.pull()
    expect(later.mem.library().chats[0]?.turns).toEqual([edited])

    // Once the desktop takes the edit, the chat syncs as usual again.
    refuse = false
    await later.sync.pull()
    expect(desk.puts.at(-1)?.turns).toEqual([edited])
    const after = setup(
      { [LIBRARY_KEY]: later.mem.library(), ...later.mem.raw() },
      fakeDesktop([desktopCopy(200, [{ role: 'user', content: 'Newer on the desktop' }])])
    )
    await after.sync.pull()
    expect(after.mem.library().chats[0]?.turns.at(-1)?.content).toBe('Newer on the desktop')
  })
})

describe('a desktop round trip', () => {
  it('keeps a generated image the desktop does not store', async () => {
    const image = 'data:image/png;base64,c3ludGhldGlj'
    const drawn: PersistedTurn = { role: 'assistant', content: '', image, generationMs: 1200 }
    const { mem, desk, sync } = setup({})
    await sync.change({ kind: 'save', id: 'chat-img', turns: [question, drawn], at: 10 })
    await sync.share({ kind: 'save', id: 'chat-img', turns: [], at: 10 })
    // The desktop keeps role and content only, then the chat goes on there.
    const kept = desk.puts.at(-1)!
    const later: DesktopConversation = {
      ...kept,
      updatedAt: 40,
      turns: [
        ...kept.turns.map((t) => ({ role: t.role, content: t.content })),
        { role: 'user', content: 'And another?' }
      ]
    }
    const pulled = setup({ [LIBRARY_KEY]: mem.library() }, fakeDesktop([later]))
    await pulled.sync.pull()
    expect(pulled.mem.library().chats[0]?.turns).toEqual([
      question,
      drawn,
      { role: 'user', content: 'And another?' }
    ])
  })
})

describe('applyLibraryChange', () => {
  const state = {
    library: library({ id: 'a', turns: [question], at: 10 }),
    deleted: { hidden: [], pending: [] }
  }

  it('saves, renames and leaves a blank title alone', () => {
    const saved = applyLibraryChange(state, {
      kind: 'save',
      id: 'a',
      turns: [question, answer],
      at: 20
    })
    expect(saved.library.chats[0]).toMatchObject({ id: 'a', updatedAt: 20, title: 'a' })
    const renamed = applyLibraryChange(saved, {
      kind: 'rename',
      id: 'a',
      title: '  New  name ',
      at: 30
    })
    expect(renamed.library.chats[0]?.title).toBe('New name')
    expect(applyLibraryChange(renamed, { kind: 'rename', id: 'a', title: ' ', at: 30 })).toEqual(
      renamed
    )
  })
})

describe('parseLibraryChange', () => {
  it('rebuilds each valid change', () => {
    expect(parseLibraryChange({ kind: 'save', id: 'a', turns: [question], at: 1, x: 1 })).toEqual({
      kind: 'save',
      id: 'a',
      turns: [question],
      at: 1
    })
    expect(parseLibraryChange({ kind: 'rename', id: 'a', title: 't', at: 30 })).toEqual({
      kind: 'rename',
      id: 'a',
      title: 't',
      at: 30
    })
    expect(parseLibraryChange({ kind: 'remove', id: 'a' })).toEqual({ kind: 'remove', id: 'a' })
    expect(parseLibraryChange({ kind: 'clear' })).toEqual({ kind: 'clear' })
  })

  it.each([
    null,
    'save',
    { kind: 'save', id: 'a', turns: [{ role: 'system', content: 'x' }], at: 1 },
    { kind: 'save', id: 'a', turns: [question], at: Number.NaN },
    { kind: 'save', id: '', turns: [question], at: 1 },
    { kind: 'rename', id: 'a', title: 3, at: 30 },
    { kind: 'rename', id: 'a', title: 't' },
    { kind: 'remove' },
    { kind: 'merge' }
  ])('refuses %j', (raw) => {
    expect(parseLibraryChange(raw)).toBeNull()
  })
})
