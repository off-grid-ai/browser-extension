// Reading the active tab: page text and screenshots.
//
// A shell around browser.tabs / browser.scripting, excluded from coverage. Every policy
// question it defers to shared/: what counts as readable text (shared/extract), and what
// counts as an acceptable image (shared/screenshot). What is left here is browser-API
// sequencing and the error strings for the ways tab access legitimately fails.

import browser from 'webextension-polyfill'
import { parseDataUrl, planResize } from '@shared/screenshot/encode'
import { envelope } from '@shared/messaging/contracts'
import type { CaptureResult, PageTextResult, Request } from '@shared/messaging/contracts'

import { browserPageFailure, classifyTabFailure, isBrowserPage } from '@shared/access/tab-failure'

/**
 * The tab the user is looking at.
 *
 * Normally the active tab of the current window. When that is one of our own pages (the panel
 * opened as a tab or a detached window), the user means the page they came from, so fall back
 * to the active tab of a normal browser window.
 */
export async function activeTab(): Promise<browser.Tabs.Tab | null> {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true })
  // A tab whose URL we cannot see is one we have no access to (or our own page in a detached
  // panel window); either way the user means a page they are browsing.
  const usable = tab?.url && !tab.url.startsWith(browser.runtime.getURL(''))
  if (tab && usable) {
    return tab
  }
  // The most recently used web page among the windows' active tabs.
  const candidates = await browser.tabs.query({ active: true, windowType: 'normal' })
  const web = candidates
    .filter((t) => /^https?:/.test(t.url ?? ''))
    .sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))
  return web[0] ?? tab ?? null
}

/**
 * Inject the content script into the active tab and send it one request.
 *
 * Shared by page-text extraction and the agent. Programmatic injection under activeTab (or the
 * user's opt-in site access), never a declared content script.
 */
export async function messageActiveTab<T>(request: Request): Promise<TabReply<T>> {
  const tab = await activeTab()
  return tab ? messageTab<T>(tab, request) : { ok: false, reason: 'No active tab.' }
}

export type TabReply<T> =
  { ok: true; value: T; tab: browser.Tabs.Tab } | { ok: false; reason: string; needsAccess?: true }

/** messageActiveTab for a tab the caller already holds (an agent run's own tab). */
export async function messageTab<T>(tab: browser.Tabs.Tab, request: Request): Promise<TabReply<T>> {
  if (!tab.id) {
    return { ok: false, reason: 'No active tab.' }
  }
  if (isBrowserPage(tab.url)) {
    return { ok: false, reason: browserPageFailure().message }
  }
  try {
    await browser.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] })
    // The top frame only: the script was injected there, and with all-sites access every
    // frame also listens, so an unaddressed message is answered by whichever frame is first.
    const reply = await browser.tabs.sendMessage(tab.id, envelope(request), { frameId: 0 })
    const value = (reply as { payload?: T } | undefined)?.payload
    return value === undefined
      ? { ok: false, reason: 'The page did not answer.' }
      : { ok: true, value, tab }
  } catch (error) {
    return failure(tab.url, error)
  }
}

/** How long a page may take to load before an action answers from what is there. */
export const SETTLE_MS = 45_000
/** How long after an action a navigation it caused may take to begin. */
const NAVIGATION_GRACE_MS = 600

/**
 * One page action, timed against navigation: it runs once the tab has loaded, and when it
 * starts a navigation (a link, a submit) the call waits for the new page. A reply lost to
 * that navigation is null with navigated true: the action did happen.
 */
export async function actInTab<T>(
  tabId: number,
  mayNavigate: boolean,
  act: () => Promise<T | null>
): Promise<{ reply: T | null; navigated: boolean }> {
  await tabSettled(tabId, SETTLE_MS)
  const watching = mayNavigate ? navigationStarts(tabId, NAVIGATION_GRACE_MS) : null
  const reply = await act().catch(() => null)
  const navigated = watching ? await watching : false
  if (navigated) {
    await tabSettled(tabId, SETTLE_MS)
  }
  return { reply, navigated }
}

/** Load a URL in a tab and wait for it to finish (or give up after a timeout). */
export async function navigateTab(tabId: number, url: string, timeoutMs = 20_000): Promise<string> {
  const loaded = waitForLoad(tabId, timeoutMs)
  await browser.tabs.update(tabId, { url })
  return (await loaded) ? `Opened ${url}.` : `Started loading ${url}; it is still loading.`
}

export async function goBackTab(tabId: number, timeoutMs = 20_000): Promise<string> {
  const loaded = waitForLoad(tabId, timeoutMs)
  await browser.tabs.goBack(tabId)
  return (await loaded) ? 'Went back.' : 'Went back; the page is still loading.'
}

/** Resolves once the tab has finished loading (now, or within `timeoutMs`). */
export function tabSettled(tabId: number, timeoutMs: number): Promise<boolean> {
  const loaded = waitForLoad(tabId, timeoutMs)
  return browser.tabs
    .get(tabId)
    .then((tab) => (tab.status === 'complete' ? true : loaded))
    .catch(() => false)
}

/** True if the tab starts loading a page within `graceMs`. Listen before acting. */
export function navigationStarts(tabId: number, graceMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const done = (value: boolean) => {
      clearTimeout(timer)
      browser.tabs.onUpdated.removeListener(listener)
      resolve(value)
    }
    const listener = (id: number, info: browser.Tabs.OnUpdatedChangeInfoType) => {
      if (id === tabId && info.status === 'loading') {
        done(true)
      }
    }
    const timer = setTimeout(() => done(false), graceMs)
    browser.tabs.onUpdated.addListener(listener)
  })
}

export function waitForLoad(tabId: number, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const done = (value: boolean) => {
      clearTimeout(timer)
      browser.tabs.onUpdated.removeListener(listener)
      resolve(value)
    }
    const listener = (id: number, info: browser.Tabs.OnUpdatedChangeInfoType) => {
      if (id === tabId && info.status === 'complete') {
        done(true)
      }
    }
    const timer = setTimeout(() => done(false), timeoutMs)
    browser.tabs.onUpdated.addListener(listener)
  })
}

export async function extractActiveTabText(): Promise<PageTextResult> {
  const tab = await activeTab()
  if (!tab?.id) {
    return { ok: false, reason: 'No active tab.' }
  }
  if (isBrowserPage(tab.url)) {
    return { ok: false, reason: browserPageFailure().message }
  }

  try {
    // Programmatic injection under activeTab — NOT a declared content script. See
    // scripts/manifest.shared.mjs for why that distinction is load-bearing.
    //
    // Injects the BUILT content.js by file, then asks it for the text. Not
    // `executeScript({ func: extractPage })`: that serializes the function body and runs it
    // in a bare page context where its module-scope constants do not exist, so the
    // selectors would be undefined at runtime while typechecking perfectly.
    await browser.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['content.js']
    })

    const reply = await browser.tabs.sendMessage(tab.id, envelope({ type: 'pageText' }))
    const value = (reply as { payload?: PageTextResult } | undefined)?.payload

    if (!value) {
      return { ok: false, reason: 'Could not read the page.' }
    }
    return value
  } catch (error) {
    // Do NOT blame permissions unconditionally. This catch previously reported "no
    // permission" for every failure, which masked a build defect (content.js emitted as an
    // ES module, so injection always threw a syntax error) for an entire test cycle — the
    // message sent the user hunting for a toolbar prompt that was never going to appear.
    //
    // Report what actually happened, and only name the permission fix when the browser
    // actually said it was a permission problem.
    return failure(tab.url, error)
  }
}

/** A failed tab operation, flagged when the fix is granting site access. */
function failure(
  url: string | undefined,
  error: unknown
): { ok: false; reason: string; needsAccess?: true } {
  const f = classifyTabFailure(url, error)
  return f.kind === 'needs-access'
    ? { ok: false, reason: f.message, needsAccess: true }
    : { ok: false, reason: f.message }
}

export async function capturePage(): Promise<CaptureResult> {
  const tab = await activeTab()
  if (!tab) {
    return { ok: false, reason: 'No active tab.' }
  }
  if (isBrowserPage(tab.url)) {
    return { ok: false, reason: browserPageFailure().message }
  }

  let dataUrl: string
  try {
    // Requires activeTab (Chrome, and Firefox 126+ — we pin 128 in the gecko block, so the
    // older <all_urls>-only behaviour is out of scope).
    // Signature is (windowId, options) — options-first silently typechecks as a windowId
    // in some @types versions and captures the wrong window.
    dataUrl = await browser.tabs.captureVisibleTab(tab.windowId, { format: 'png' })
  } catch (error) {
    return failure(tab.url, error)
  }

  const parsed = parseDataUrl(dataUrl)
  if (!parsed) {
    return { ok: false, reason: 'The capture was not a usable image.' }
  }

  const plan = planResize({ width: tab.width ?? 0, height: tab.height ?? 0, bytes: parsed.bytes })
  if (!plan.needsResize) {
    return { ok: true, dataUrl, bytes: parsed.bytes }
  }

  const shrunk = await reencode(dataUrl, plan.scale, plan.quality)
  const reparsed = shrunk ? parseDataUrl(shrunk) : null
  if (!shrunk || !reparsed) {
    // Re-encoding failed (no OffscreenCanvas, or a decode error). Sending the oversized
    // original is better than sending nothing — the gateway may still accept it.
    return { ok: true, dataUrl, bytes: parsed.bytes }
  }
  return { ok: true, dataUrl: shrunk, bytes: reparsed.bytes }
}

/**
 * Re-encode a data URI smaller, as JPEG.
 *
 * OffscreenCanvas because an MV3 service worker has no DOM — `document.createElement`
 * is not available here, which is the trap in every tutorial that assumes a background page.
 */
export async function reencode(
  dataUrl: string,
  scale: number,
  quality: number
): Promise<string | null> {
  try {
    const blob = await (await fetch(dataUrl)).blob()
    const bitmap = await createImageBitmap(blob)
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))

    const canvas = new OffscreenCanvas(width, height)
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      return null
    }
    ctx.drawImage(bitmap, 0, 0, width, height)
    bitmap.close()

    const out = await canvas.convertToBlob({ type: 'image/jpeg', quality })
    const buffer = await out.arrayBuffer()
    return `data:image/jpeg;base64,${arrayBufferToBase64(buffer)}`
  } catch {
    return null
  }
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  // Chunked: String.fromCharCode(...bytes) blows the argument limit on a megabyte image.
  const CHUNK = 0x8000
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(binary)
}
