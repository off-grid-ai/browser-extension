// Scribe's worker side: answers the content script's writing requests for the exact frame that
// asked, and the panel's review. A shell, behaviour-tested: the request contract is
// shared/writing/contracts.ts, the desktop calls and their failures shared/writing/desktop-calls.ts,
// the site switch shared/writing/site-prefs.ts, all pure.
//
// Text goes only to the paired desktop over the sealed bridge. Nothing here logs it.

import browser from 'webextension-polyfill'
import { ALL_SITES } from '@shared/bridge/task-access'
import { PANEL_ROUTE_KEY } from '@shared/inline/panel-route'
import type { ScribeRequest, ScribeState } from '@shared/writing/contracts'
import {
  dictionary,
  feedback,
  grammar,
  review,
  rewrite,
  teach,
  tone
} from '@shared/writing/desktop-calls'
import {
  SCRIBE_FOCUSED,
  type ApplyResult,
  type FocusedReply,
  type ScribeApply,
  type WritingPanelRequest
} from '@shared/writing/panel-contracts'
import { writableAt, type FocusedField } from '@shared/writing/focused'
import { envelope } from '@shared/messaging/contracts'
import { writingRouteFor } from '@shared/writing/review-route'
import {
  isOff,
  parseOffSites,
  SCRIBE_OFF_SITES_KEY,
  siteKey,
  withSite
} from '@shared/writing/site-prefs'
import { scribeStateFor } from '@shared/writing/state'
import { cancelRewrite, readRewrite, startRewrite, warmModel } from '@shared/writing/stream-calls'
import { modelToLoad } from '@shared/writing/improve'
import { mergeReview } from '@shared/writing/review-merge'
import { desktop } from './desktop'
import { liveCheck, liveEngine } from './scribe-check'
import { openPanel } from './panel'

const DICTIONARY_MS = 5 * 60_000
let words: { at: number; list: string[] } | null = null

async function offSites(): Promise<string[]> {
  return parseOffSites(
    (await browser.storage.local.get(SCRIBE_OFF_SITES_KEY))[SCRIBE_OFF_SITES_KEY]
  )
}

async function personalWords(): Promise<string[]> {
  if (!words || Date.now() - words.at > DICTIONARY_MS) {
    words = { at: Date.now(), list: await dictionary(desktop) }
    liveEngine().setWords(words.list)
  }
  return words.list
}

async function state(site: string): Promise<ScribeState> {
  const off = isOff(await offSites(), site)
  const link = off ? null : await desktop.state().catch(() => null)
  const allSites = await browser.permissions.contains(ALL_SITES).catch(() => false)
  const next = scribeStateFor({ off, link, allSites })
  if (next.state === 'on') {
    // The person's words (names, contacts) stay in the worker's checker; no page ever gets them.
    await personalWords()
  }
  return next
}

/** A word added or taken back: the desktop learns it, and the cached dictionary is stale. */
function learnWord(req: Extract<ScribeRequest, { type: 'scribe.teach' }>): null {
  words = null
  liveEngine().teach(req.word, req.known)
  void teach(desktop, req.word, req.known)
  return null
}

async function setSite(site: string, off: boolean): Promise<null> {
  await browser.storage.local.set({
    [SCRIBE_OFF_SITES_KEY]: withSite(await offSites(), site, off)
  })
  return null
}

/** Scribe's bundle, into the one frame that asked: its tab and frame as the browser reports. */
async function load(sender: browser.Runtime.MessageSender): Promise<null> {
  const tabId = sender.tab?.id
  if (tabId !== undefined) {
    await loadInto(tabId, sender.frameId ?? 0)
  }
  return null
}

/** Scribe's bundle into one frame. It runs once a frame (../content/scribe-entry.ts). */
async function loadInto(tabId: number, frameId: number): Promise<void> {
  await browser.scripting
    .executeScript({ target: { tabId, frameIds: [frameId] }, files: ['scribe.js'] })
    .catch(() => undefined)
}

/** The chat model the chip named, loaded by the desktop. */
async function loadModel(): Promise<boolean> {
  const pick = modelToLoad(await desktop.modelInventory().catch(() => null))
  return pick
    ? desktop.activateModel(pick.id, 'text').then(
        () => true,
        () => false
      )
    : false
}

/** Open the panel first, inside the click's gesture; the panel picks the note up as it lands. */
async function openReview(
  req: Extract<ScribeRequest, { type: 'scribe.review' }>,
  sender: browser.Runtime.MessageSender
): Promise<null> {
  const tabId = sender.tab?.id
  const panel = openPanel(sender.tab?.windowId).catch(() => undefined)
  const target = tabId === undefined ? undefined : { tabId, frameId: sender.frameId ?? 0 }
  await browser.storage.session.set({
    [PANEL_ROUTE_KEY]: writingRouteFor(req.text, Date.now(), {
      ...(target ? { target } : {}),
      ...(req.markdown ? { markdown: req.markdown } : {})
    })
  })
  await panel
  return null
}

export async function handleScribe(
  req: ScribeRequest,
  sender: browser.Runtime.MessageSender
): Promise<unknown> {
  const site = siteKey(sender.url ?? '')
  if (!site) {
    return req.type === 'scribe.state' ? { state: 'off' } : null
  }
  if (REWRITING.has(req.type)) {
    return rewriting(req as Rewriting, site)
  }
  if (CHECKING.has(req.type)) {
    return checking(req as Checking)
  }
  switch (req.type) {
    case 'scribe.state':
      return state(site)
    case 'scribe.load':
      return load(sender)
    case 'scribe.feedback':
      return feedback(desktop, req)
    case 'scribe.teach':
      return learnWord(req)
    default:
      return 'isTrusted' in req && req.isTrusted ? clicked(req as Click, { site, sender }) : null
  }
}

type Rewriting = Extract<
  ScribeRequest,
  { type: 'scribe.rewrite' | 'scribe.rewriteStart' | 'scribe.rewriteRead' | 'scribe.rewriteCancel' }
>

type Checking = Extract<
  ScribeRequest,
  { type: 'scribe.check' | 'scribe.grammar' | 'scribe.tone' | 'scribe.warm' | 'scribe.modelToLoad' }
>

const CHECKING = new Set<string>([
  'scribe.check',
  'scribe.grammar',
  'scribe.tone',
  'scribe.warm',
  'scribe.modelToLoad'
])

/** The checks and the chat model's readiness: no site switch or click involved. */
function checking(req: Checking): Promise<unknown> {
  switch (req.type) {
    case 'scribe.check':
      return liveCheck(req.text)
    case 'scribe.grammar':
      return grammar(desktop, req.text)
    case 'scribe.tone':
      return tone(desktop, req.text)
    default:
      return chatModel(req)
  }
}

/** The chat model: start it early (the chip appeared), or name the one Load model would load. */
function chatModel(
  req: Extract<ScribeRequest, { type: 'scribe.warm' | 'scribe.modelToLoad' }>
): Promise<unknown> {
  return req.type === 'scribe.warm'
    ? warmModel(desktop)
    : desktop
        .modelInventory()
        .catch(() => null)
        .then(modelToLoad)
}

const REWRITING = new Set<string>([
  'scribe.rewrite',
  'scribe.rewriteStart',
  'scribe.rewriteRead',
  'scribe.rewriteCancel'
])

/** A rewrite for the page: whole, or streamed (start, read, cancel). The site is its surface. */
function rewriting(req: Rewriting, site: string): Promise<unknown> {
  switch (req.type) {
    case 'scribe.rewrite':
      return rewrite(desktop, req, site)
    case 'scribe.rewriteStart':
      return startRewrite(desktop, req, site)
    case 'scribe.rewriteRead':
      return readRewrite(desktop, req.id, req.from)
    default:
      return cancelRewrite(desktop, req.id).then(() => null)
  }
}

type Click = Extract<ScribeRequest, { isTrusted: boolean }>

/** What a real press in the card or badge asks for. A scripted press asks for nothing. */
function clicked(
  req: Click,
  from: { site: string; sender: browser.Runtime.MessageSender }
): Promise<unknown> {
  switch (req.type) {
    case 'scribe.review':
      return openReview(req, from.sender)
    case 'scribe.loadModel':
      return loadModel()
    case 'scribe.openDesktop':
      // The panel's desktop screen says how to start Off Grid and connects by itself.
      return openPanel(from.sender.tab?.windowId).catch(() => null)
    default:
      return setSite(from.site, req.type === 'scribe.siteOff')
  }
}

/**
 * What the page in that frame reports: the box the person is in, or its selection. The content
 * script goes in first where it is not yet (a right-click grants the tab); it runs once a frame.
 */
export async function readField(tabId: number, frameId: number): Promise<FocusedField | null> {
  await browser.scripting
    .executeScript({ target: { tabId, frameIds: [frameId] }, files: ['content.js'] })
    .catch(() => undefined)
  const reply = (await browser.tabs
    .sendMessage(tabId, envelope({ type: SCRIBE_FOCUSED }), { frameId })
    .catch(() => undefined)) as { payload?: FocusedField | null } | undefined
  return reply?.payload ?? null
}

/** The box the person is in on the active tab, with where to write back and the site switch. */
async function focused(): Promise<FocusedReply | null> {
  // The browser window last used, never a popup (a panel detached into its own window).
  const win = await browser.windows
    // Chrome and Firefox both take windowTypes here; the polyfill's types lag.
    .getLastFocused({ windowTypes: ['normal'] } as browser.Windows.GetInfo)
    .catch(() => undefined)
  const [tab] = await browser.tabs
    .query({
      active: true,
      ...(win?.id === undefined ? { currentWindow: true } : { windowId: win.id })
    })
    .catch(() => [])
  if (tab?.id === undefined) {
    return null
  }
  const field = await readField(tab.id, 0)
  if (!field) {
    return null
  }
  const off = isOff(await offSites(), field.site)
  const { editable: _editable, span: _span, ...read } = field
  return { ...read, off, ...writableAt(field, { tabId: tab.id, frameId: 0 }) }
}

/** The panel's review: the desktop's calls, and a fix written back into the page's field. */
export async function handleWritingPanel(req: WritingPanelRequest): Promise<unknown> {
  switch (req.type) {
    case 'writing.review': {
      // The desktop's review and the extension's own live check, merged (shared/writing/review-merge).
      const [found, local] = await Promise.all([review(desktop, req.text), liveCheck(req.text)])
      return mergeReview(found, local, req.text)
    }
    case 'writing.rewrite':
      return rewrite(desktop, req)
    case 'writing.rewriteStart':
      return startRewrite(desktop, req)
    case 'writing.rewriteRead':
      return readRewrite(desktop, req.id, req.from)
    case 'writing.rewriteCancel':
      return cancelRewrite(desktop, req.id).then(() => null)
    case 'writing.focused':
      return focused()
    case 'writing.siteOn':
      return setSite(req.site, false)
    case 'writing.feedback':
      return feedback(desktop, req.entry)
    case 'writing.apply': {
      // A box Scribe stays out of unasked (a rename box) has no Scribe in its frame yet.
      await loadInto(req.target.tabId, req.target.frameId)
      const apply: ScribeApply = { type: 'scribe.apply', change: req.change }
      const reply = (await browser.tabs
        .sendMessage(req.target.tabId, envelope(apply), { frameId: req.target.frameId })
        .catch(() => undefined)) as { payload?: ApplyResult } | undefined
      return reply?.payload ?? { ok: false, reason: 'gone' }
    }
  }
}
