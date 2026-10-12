import { describe, expect, it } from 'vitest'
import { LIBRARY_KEY } from '../chat/library'
import type { PersistedTurn } from '../chat/persisted'
import { type DesktopConversation } from './link'
import { applyLibraryChange, parseLibraryChange, type LibraryChange } from './chat-sync'

import { answer, fakeDesktop, library, question, setup } from './__tests__/chat-sync-fixtures'

describe('chat sync and library changes', () => {
  it('keeps an answer saved while a sync was between its read and its write', async () => {
    const { mem, desk, sync } = setup({
      [LIBRARY_KEY]: library({ id: 'chat-1', turns: [question], at: 10 })
    })
    let release!: () => void
    let reached!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    const started = new Promise<void>((resolve) => (reached = resolve))
    desk.onList(async () => {
      reached()
      await held
    })
    const pulling = sync.pull()
    await started

    const save: LibraryChange = { kind: 'save', id: 'chat-1', turns: [question, answer], at: 20 }
    const saving = sync.change(save)
    release()
    await Promise.all([pulling, saving])
    await sync.share(save)

    expect(mem.library().chats.find((c) => c.id === 'chat-1')?.turns).toEqual([question, answer])
    const sent = desk.puts.filter((c) => c.id === 'chat-1')
    expect(sent).toEqual([])
  })

  it('merges Desktop chats without uploading cached transcripts', async () => {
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
    expect(desk.puts).toEqual([])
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
})

describe('Desktop authority', () => {
  it('replaces a newer local transcript without uploading it', async () => {
    const desk = fakeDesktop([
      {
        id: 'chat-e',
        title: 'Desktop',
        createdAt: 1,
        updatedAt: 90,
        origin: 'browser',
        turns: [question, answer]
      }
    ])
    const { mem, sync } = setup(
      {
        [LIBRARY_KEY]: library({
          id: 'chat-e',
          turns: [{ role: 'user', content: 'Stale edit' }],
          at: 100
        })
      },
      desk
    )
    await sync.pull()
    expect(mem.library().chats[0]?.turns).toEqual(
      [question, answer].map((t, desktopTurnIndex) => ({ ...t, desktopTurnIndex }))
    )
    expect(desk.puts).toEqual([])
    await sync.change({ kind: 'rename', id: 'chat-e', title: 'Renamed', at: 101 })
    await sync.share({ kind: 'rename', id: 'chat-e', title: 'Renamed', at: 101 })
    expect(desk.puts[0]).toMatchObject({ title: 'Renamed', turns: [] })
  })
})

describe('a desktop round trip', () => {
  it('keeps a generated image the desktop does not store', async () => {
    const image = 'data:image/png;base64,c3ludGhldGlj'
    const drawn: PersistedTurn = { role: 'assistant', content: '', image, generationMs: 1200 }
    const { mem, sync } = setup({})
    await sync.change({ kind: 'save', id: 'chat-img', turns: [question, drawn], at: 10 })
    await sync.share({ kind: 'save', id: 'chat-img', turns: [], at: 10 })
    // The desktop keeps role and content only, then the chat goes on there.
    const kept = { ...mem.library().chats[0]!, origin: 'browser' as const }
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
    expect(pulled.mem.library().chats[0]?.turns).toEqual(
      [question, drawn, { role: 'user', content: 'And another?' }].map((t, desktopTurnIndex) => ({
        ...t,
        desktopTurnIndex
      }))
    )
  })
})

describe('applyLibraryChange', () => {
  const state = library({ id: 'a', turns: [question], at: 10 })

  it('saves, renames and leaves a blank title alone', () => {
    const saved = applyLibraryChange(state, {
      kind: 'save',
      id: 'a',
      turns: [question, answer],
      at: 20
    })
    expect(saved.chats[0]).toMatchObject({ id: 'a', updatedAt: 20, title: 'a' })
    const renamed = applyLibraryChange(saved, {
      kind: 'rename',
      id: 'a',
      title: '  New  name ',
      at: 30
    })
    expect(renamed.chats[0]?.title).toBe('New name')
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
