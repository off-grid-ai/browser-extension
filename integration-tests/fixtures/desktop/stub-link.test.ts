import { describe, expect, it } from 'vitest'
import { PAIRING_CODE, parseResponse } from '../../../src/shared/vault/protocol'
import { createMemoryStore } from './kv'
import type { DesktopConversation, DesktopLink } from '../../../src/shared/desktop/link'
import { DEMO_CONVERSATION_ID } from './stub-chats'
import {
  DEFAULT_DEVICE_NAME,
  STUB_DESKTOP_NAME,
  STUB_LINK_KEY,
  createStubLink,
  keepassId,
  pairingCode,
  parseLinkRecord
} from './stub-link'
import { DEMO_PREFIX } from './stub-tools'

const NOW = Date.UTC(2026, 9, 4, 12)

const conv: DesktopConversation = {
  id: 'c1',
  title: 'From the browser',
  createdAt: NOW,
  updatedAt: NOW + 1,
  origin: 'browser',
  turns: [{ role: 'user', content: 'hi' }]
}

/** Every caller goes through the interface; this helper only knows DesktopLink. */
async function pairedLink(): Promise<{
  link: DesktopLink
  store: ReturnType<typeof createMemoryStore>
}> {
  const store = createMemoryStore()
  const link = createStubLink(store, () => NOW, { deviceName: 'Chrome on this Mac' })
  await link.pair()
  return { link, store }
}

describe('stub link: unpaired', () => {
  it('stores Desktop transcripts without granting browser access', async () => {
    const link = createStubLink(createMemoryStore(), () => NOW)
    const indexed = {
      ...conv,
      turns: [{ role: 'user' as const, content: 'hi', desktopTurnIndex: 7 }]
    }
    await link.chats.put(indexed)
    expect((await link.chats.list())[0]).toEqual(indexed)
    expect(await link.listConversations()).toEqual([])
    await expect(link.putConversation(conv)).rejects.toMatchObject({ code: 'not_paired' })
    await expect(
      link.chats.put({ ...conv, turns: [{ role: 'system' as never, content: 'bad' }] })
    ).rejects.toMatchObject({ code: 'invalid' })
    await link.pair()
    expect((await link.listConversations())[0]).toEqual(indexed)
  })

  it('reports stub mode, unpaired, with the default device name', async () => {
    const link = createStubLink(createMemoryStore(), () => NOW)
    expect(await link.state()).toEqual({
      mode: 'stub',
      definitive: true,
      paired: false,
      deviceName: DEFAULT_DEVICE_NAME,
      desktopName: STUB_DESKTOP_NAME
    })
  })

  it('behaves like an unpaired device everywhere', async () => {
    const link = createStubLink(createMemoryStore(), () => NOW)
    expect(await link.listConversations()).toEqual([])
    expect(await link.tools()).toEqual([])
    expect(await link.runTool('reminders_list', {})).toEqual({
      ok: false,
      output: `${DEMO_PREFIX} This browser is not paired with the desktop.`
    })
    await expect(link.putConversation(conv)).rejects.toMatchObject({ code: 'not_paired' })
    await expect(link.deleteConversation('c1')).rejects.toMatchObject({ code: 'not_paired' })
    expect(await link.vault({ id: '1', type: 'status' })).toEqual({
      id: '1',
      type: 'status',
      state: 'not_paired'
    })
  })
})

describe('stub link: pairing', () => {
  it('demo settings: none before pairing, validated changes after', async () => {
    const link = createStubLink(createMemoryStore(), () => NOW)
    expect(await link.settings('image')).toBeNull()
    await expect(link.setSettings('image', { steps: 10 })).rejects.toThrow()
    await link.pair()
    expect(await link.setSettings('image', { steps: 10 })).toMatchObject({ steps: 10 })
    await expect(link.setSettings('image', { steps: 99 })).rejects.toThrow('invalid')
  })

  it('pair returns a six-word code and persists the pairing', async () => {
    const store = createMemoryStore()
    const link = createStubLink(store, () => NOW)
    const { code } = await link.pair()
    expect(code).toMatch(PAIRING_CODE)
    expect(code.split('-')).toHaveLength(6)
    expect((await link.state()).paired).toBe(true)
    expect(await store.get(STUB_LINK_KEY)).toEqual({ version: 1, paired: true, code })
    const reopened = createStubLink(store, () => NOW)
    expect((await reopened.state()).paired).toBe(true)
  })

  it('the vault pairingCode request pairs too', async () => {
    const link = createStubLink(createMemoryStore(), () => NOW)
    const res = await link.vault({ id: 'p', type: 'pairingCode' })
    expect(parseResponse(res)).toEqual(res)
    expect((await link.state()).paired).toBe(true)
    expect(await link.vault({ id: 's', type: 'status' })).toMatchObject({ state: 'unlocked' })
  })

  it('a corrupt pairing record reads as unpaired', async () => {
    const store = createMemoryStore({ [STUB_LINK_KEY]: { version: 1, paired: 'yes' } })
    expect((await createStubLink(store, () => NOW).state()).paired).toBe(false)
  })

  it('parseLinkRecord', () => {
    expect(parseLinkRecord(null)).toEqual({ version: 1, paired: false })
    expect(parseLinkRecord({ version: 2, paired: true })).toEqual({ version: 1, paired: false })
    expect(parseLinkRecord({ version: 1, paired: true, code: 'Not A Code' })).toEqual({
      version: 1,
      paired: true
    })
    expect(parseLinkRecord({ version: 1, paired: true, code: 'a-b-c-d-e-f' })).toEqual({
      version: 1,
      paired: true,
      code: 'a-b-c-d-e-f'
    })
  })

  it('pairingCode uses the injected randomness', () => {
    const zero = (buf: Uint32Array): void => {
      buf.fill(0)
    }
    expect(pairingCode(zero)).toBe('able-able-able-able-able-able')
  })
})

describe('stub link: paired', () => {
  it('uses the given device name', async () => {
    const { link } = await pairedLink()
    expect(await link.state()).toMatchObject({ paired: true, deviceName: 'Chrome on this Mac' })
  })

  it('lists, puts and deletes conversations, newest first', async () => {
    const { link } = await pairedLink()
    expect((await link.listConversations()).map((c) => c.id)).toEqual([DEMO_CONVERSATION_ID])
    await link.putConversation(conv)
    expect((await link.listConversations())[0]).toEqual({
      ...conv,
      turns: conv.turns.map((t, desktopTurnIndex) => ({ ...t, desktopTurnIndex }))
    })
    await link.deleteConversation('c1')
    expect((await link.listConversations()).map((c) => c.id)).toEqual([DEMO_CONVERSATION_ID])
  })

  it('serves the catalog and runs tools', async () => {
    const { link } = await pairedLink()
    const tools = await link.tools()
    expect(tools.map((t) => t.name)).toContain('notion_search')
    // A copy: mutating it cannot change the catalog.
    tools.length = 0
    expect((await link.tools()).length).toBeGreaterThan(0)
    expect(await link.runTool('mail_send', { to: 'sam@offgrid.test' })).toMatchObject({ ok: true })
    expect(await link.runTool('nope', {})).toMatchObject({ ok: false })
  })

  it('answers vault requests from the seeded demo vault', async () => {
    const { link } = await pairedLink()
    const res = await link.vault({ id: 'm', type: 'match', origin: 'https://github.com' })
    expect(res).toMatchObject({ type: 'matches', entries: [{ title: 'GitHub (demo)' }] })
  })
})

describe('keepassId', () => {
  it('is shaped like the desktop vault ids: 24 base64 characters ending in ==', () => {
    expect(keepassId()).toMatch(/^[A-Za-z0-9+/]{22}==$/)
  })
})
