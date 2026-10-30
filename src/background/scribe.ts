// Scribe's worker side: answers the content script's writing requests for the exact frame that
// asked, and the panel's review. A shell, excluded from coverage: the request contract is
// shared/writing/contracts.ts, the desktop calls and their failures shared/writing/desktop-calls.ts,
// the site switch shared/writing/site-prefs.ts, all pure.
//
// Text goes only to the paired desktop over the sealed bridge. Nothing here logs it.

import browser from 'webextension-polyfill'
import { ALL_SITES } from '@shared/bridge/task-access'
import { PANEL_ROUTE_KEY } from '@shared/inline/panel-route'
import type { ScribeRequest, ScribeState } from '@shared/writing/contracts'
import { dictionary, feedback, grammar, review, rewrite } from '@shared/writing/desktop-calls'
import type { ApplyResult, ScribeApply, WritingPanelRequest } from '@shared/writing/panel-contracts'
import { envelope } from '@shared/messaging/contracts'
import { writingRouteFor } from '@shared/writing/review-route'
import {
  isOff,
  parseOffSites,
  SCRIBE_OFF_SITES_KEY,
  siteKey,
  withSite
} from '@shared/writing/site-prefs'
import { desktop } from './desktop'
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
  }
  return words.list
}

async function state(site: string): Promise<ScribeState> {
  if (isOff(await offSites(), site)) {
    return { state: 'off' }
  }
  const link = await desktop.state().catch(() => null)
  if (!link || link.mode === 'unavailable') {
    // Definitive while away means no pairing was ever made, so opening the app is not enough.
    return { state: 'away', reason: link?.definitive ? 'not_paired' : 'offline' }
  }
  if (!link.paired) {
    return { state: 'away', reason: 'not_paired' }
  }
  if (!link.features?.pro) {
    return { state: 'away', reason: 'pro_required' }
  }
  const allSites = await browser.permissions.contains(ALL_SITES).catch(() => false)
  return { state: 'on', dictionary: await personalWords(), allSites }
}

/** Accept, Wrong or a new word: the desktop learns it; a new word refreshes the dictionary. */
function learn(req: Extract<ScribeRequest, { type: 'scribe.feedback' }>): null {
  if (req.verdict === 'added') {
    words = null
  }
  void feedback(desktop, req)
  return null
}

async function turnOff(site: string): Promise<null> {
  await browser.storage.local.set({
    [SCRIBE_OFF_SITES_KEY]: withSite(await offSites(), site, true)
  })
  return null
}

/** Open the panel first, inside the click's gesture; the panel picks the note up as it lands. */
async function openReview(text: string, sender: browser.Runtime.MessageSender): Promise<null> {
  const tabId = sender.tab?.id
  const panel = openPanel(sender.tab?.windowId).catch(() => undefined)
  const target = tabId === undefined ? undefined : { tabId, frameId: sender.frameId ?? 0 }
  await browser.storage.session.set({
    [PANEL_ROUTE_KEY]: writingRouteFor(text, Date.now(), target)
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
  switch (req.type) {
    case 'scribe.state':
      return state(site)
    case 'scribe.grammar':
      return grammar(desktop, req.text)
    case 'scribe.rewrite':
      return rewrite(desktop, req.text, req.mode)
    case 'scribe.feedback':
      return learn(req)
    case 'scribe.siteOff':
      return req.isTrusted ? turnOff(site) : null
    case 'scribe.review':
      return req.isTrusted ? openReview(req.text, sender) : null
    case 'scribe.openDesktop':
      // The panel's desktop screen says how to start Off Grid and connects by itself.
      return req.isTrusted ? openPanel(sender.tab?.windowId).catch(() => null) : null
  }
}

/** The panel's review: the desktop's calls, and a fix written back into the page's field. */
export async function handleWritingPanel(req: WritingPanelRequest): Promise<unknown> {
  switch (req.type) {
    case 'writing.review':
      return review(desktop, req.text)
    case 'writing.rewrite':
      return rewrite(desktop, req.text, req.mode)
    case 'writing.apply': {
      const apply: ScribeApply = { type: 'scribe.apply', change: req.change }
      const reply = (await browser.tabs
        .sendMessage(req.target.tabId, envelope(apply), { frameId: req.target.frameId })
        .catch(() => undefined)) as { payload?: ApplyResult } | undefined
      return reply?.payload ?? { ok: false, reason: 'gone' }
    }
  }
}
