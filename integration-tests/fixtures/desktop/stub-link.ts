import { mediaLink } from '../../../src/shared/desktop/media-link'
// The stub desktop: a DesktopLink that behaves like OGAD without OGAD.
//
// Composes the stub vault, conversation store and tool catalog behind the DesktopLink
// interface so the extension's vault, synced chats and desktop tools are wired end to end
// now. The sync-backed link replaces this file's role later; callers do not change.
//
// Pairing: the extension shows a six-word code, and where OGAD's Devices screen would
// approve it, the stub approves at once. Unpaired, the link behaves like an unpaired
// device: vault answers not_paired, the lists are empty, writes and tool runs are refused.

import { generatePassphrase } from '../vault/generator'
import { PAIRING_CODE } from '../../../src/shared/vault/protocol'
import { cryptoRandom, type RandomSource } from '../vault/random'
import { createSerialQueue } from './kv'
import {
  DesktopLinkError,
  type DesktopConversation,
  type DesktopLink,
  type DesktopTool,
  type KeyValueStore,
  type LinkState,
  type ToolRun
} from '../../../src/shared/desktop/link'
import { createStubChats, type StubChats } from './stub-chats'
import { DEMO_PREFIX, runStubTool, STUB_TOOLS } from './stub-tools'
import { createStubVault } from './stub-vault'
import { createStubSettings } from './stub-settings'
import { parseSettingsPatch } from '../../../src/shared/bridge/settings'

export const STUB_LINK_KEY = 'offgrid.desktop-stub.link.v1'
export const STUB_DESKTOP_NAME = 'Off Grid AI Desktop (stub)'
export const DEFAULT_DEVICE_NAME = 'This browser'
export const PAIRING_WORDS = 6

export interface StubLinkOptions {
  /** How this browser is named on the desktop, e.g. "Chrome on this Mac". */
  readonly deviceName?: string
  /** Randomness for pairing codes and seeded demo passwords. Defaults to WebCrypto. */
  readonly rng?: RandomSource
  /** Id source for new vault entries. Defaults to crypto.randomUUID. */
  readonly newId?: () => string
}

export interface StubLink extends DesktopLink {
  /** Desktop-owned storage; browser access still goes through the paired link methods. */
  readonly chats: StubChats
}

interface LinkRecord {
  readonly version: 1
  readonly paired: boolean
  readonly code?: string
}

/** Validate the stored pairing record. Anything malformed means "not paired". */
export function parseLinkRecord(raw: unknown): LinkRecord {
  if (typeof raw !== 'object' || raw === null) {
    return { version: 1, paired: false }
  }
  const r = raw as { version?: unknown; paired?: unknown; code?: unknown }
  if (r.version !== 1 || r.paired !== true) {
    return { version: 1, paired: false }
  }
  return typeof r.code === 'string' && PAIRING_CODE.test(r.code)
    ? { version: 1, paired: true, code: r.code }
    : { version: 1, paired: true }
}

/** A pairing code in the protocol's PAIRING_CODE format: six lowercase words. */
export function pairingCode(rng: RandomSource): string {
  return generatePassphrase(
    { words: PAIRING_WORDS, separator: '-', capitalize: false, includeNumber: false },
    rng
  )
}

/** Ids shaped like the desktop's: KeePass uuids are base64 (/ + and =), not hex. */
export function keepassId(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))))
}

export function createStubLink(
  store: KeyValueStore,
  now: () => number,
  opts: StubLinkOptions = {}
): StubLink {
  const rng = opts.rng ?? cryptoRandom
  const newId = opts.newId ?? keepassId
  const deviceName = opts.deviceName ?? DEFAULT_DEVICE_NAME
  const serial = createSerialQueue()

  const isPaired = async (): Promise<boolean> =>
    parseLinkRecord(await store.get(STUB_LINK_KEY)).paired

  const pair = (): Promise<string> =>
    serial(async () => {
      const code = pairingCode(rng)
      const record: LinkRecord = { version: 1, paired: true, code }
      await store.set(STUB_LINK_KEY, record)
      return code
    })

  const requirePaired = async (): Promise<void> => {
    if (!(await isPaired())) {
      throw new DesktopLinkError('not_paired', 'This browser is not paired with the desktop.')
    }
  }

  const vault = createStubVault({ store, now, newId, rng, pairing: { isPaired, pair } })
  const chats = createStubChats(store, now)
  const settings = createStubSettings()

  return {
    ...mediaLink(async () => {
      await requirePaired()
      throw new Error('The demo desktop has no media models.')
    }),
    chats,
    // The demo desktop checks no writing: no grammar issues, and rewrites need a model.
    writing: async (method) => {
      await requirePaired()
      if (method === 'rewrite') {
        throw new Error('no-model')
      }
      if (method === 'tone') {
        return { tone: null }
      }
      return method === 'dictionary' ? { words: [] } : { issues: [] }
    },
    // The demo desktop never changes its settings on its own, so there is nothing to watch.
    watchSettings: async () => null,
    startChat: async () => {
      throw new Error('Connect Desktop to run a chat.')
    },
    readChat: async () => {
      throw new Error('Connect Desktop to read a chat.')
    },
    stopChat: async () => false,
    controlChat: async () => false,
    guideChat: async () => ({ accepted: false, reason: 'Desktop is not connected.' }),
    state: async (): Promise<LinkState> => ({
      mode: 'stub',
      definitive: true,
      paired: await isPaired(),
      deviceName,
      desktopName: STUB_DESKTOP_NAME
    }),
    pair: async () => ({ code: await pair() }),
    unpair: async () => {
      await store.set(STUB_LINK_KEY, { version: 1, paired: false } satisfies LinkRecord)
    },
    vault,
    conversationPage: async (params) => {
      await requirePaired()
      return chats.page(params)
    },
    listConversations: async (): Promise<DesktopConversation[]> =>
      (await isPaired()) ? chats.list() : [],
    putConversation: async (c) => {
      await requirePaired()
      await chats.put(c)
    },
    deleteConversation: async (id) => {
      await requirePaired()
      await chats.remove(id)
    },
    // The stub keeps one version of each turn.
    selectConversationVersion: async () => {
      await requirePaired()
      throw new Error('chats_unavailable')
    },
    tools: async (): Promise<DesktopTool[]> => ((await isPaired()) ? [...STUB_TOOLS] : []),
    runTool: async (name, args): Promise<ToolRun> =>
      (await isPaired())
        ? runStubTool(STUB_TOOLS, { name, args }, now())
        : { ok: false, output: `${DEMO_PREFIX} This browser is not paired with the desktop.` },
    // The demo desktop runs no long tasks; its tools answer at once.
    latestTask: async () => null,
    stopTask: async () => false,
    reportMeeting: async () => false,
    setTaskRole: async () => {
      throw new Error(`${DEMO_PREFIX} The demo desktop has no task models to change.`)
    },
    settings: async (section) => ((await isPaired()) ? settings.read(section) : null),
    setSettings: async (section, patch) => {
      await requirePaired()
      const valid = parseSettingsPatch(section, patch)
      if (!valid) {
        throw new Error('invalid')
      }
      settings.write(section, valid)
      return settings.read(section)
    }
  }
}
