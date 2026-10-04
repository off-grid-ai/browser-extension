// Reading the active tab: page text and screenshots.
//
// A shell around browser.tabs / browser.scripting, excluded from coverage. Every policy
// question it defers to shared/: what counts as readable text (shared/extract), and what
// counts as an acceptable image (shared/screenshot). What is left here is browser-API
// sequencing and the error strings for the ways tab access legitimately fails.

import browser from 'webextension-polyfill'
import { parseDataUrl, planResize } from '@shared/screenshot/encode'
import { envelope } from '@shared/messaging/contracts'
import type { CaptureResult, PageTextResult } from '@shared/messaging/contracts'

/** Pages no extension can script or capture, on any browser. */
const RESTRICTED = /^(chrome|edge|about|moz-extension|chrome-extension|view-source|devtools):/

async function activeTab(): Promise<browser.Tabs.Tab | null> {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true })
  return tab ?? null
}

export async function extractActiveTabText(): Promise<PageTextResult> {
  const tab = await activeTab()
  if (!tab?.id) {
    return { ok: false, reason: 'No active tab.' }
  }
  if (tab.url && RESTRICTED.test(tab.url)) {
    return { ok: false, reason: 'This is a browser page, which extensions cannot read.' }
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
    return { ok: false, reason: describeInjectionFailure(error) }
  }
}

/** Turn an injection error into something that points at the real cause. */
function describeInjectionFailure(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)

  if (/cannot access|permission|host permission/i.test(message)) {
    return 'No permission for this tab. Click the Off Grid AI toolbar icon on this page first.'
  }
  if (/receiving end does not exist|could not establish connection/i.test(message)) {
    return 'The page did not respond. Reload the tab and try again.'
  }
  // Anything else is ours: a bundling problem, a thrown extraction error, a CSP block.
  // Surfacing the raw message is the point — a generic string would hide the next such bug.
  return `Could not read the page: ${message}`
}

export async function capturePage(): Promise<CaptureResult> {
  const tab = await activeTab()
  if (!tab) {
    return { ok: false, reason: 'No active tab.' }
  }
  if (tab.url && RESTRICTED.test(tab.url)) {
    return { ok: false, reason: 'This is a browser page, which extensions cannot capture.' }
  }

  let dataUrl: string
  try {
    // Requires activeTab (Chrome, and Firefox 126+ — we pin 128 in the gecko block, so the
    // older <all_urls>-only behaviour is out of scope).
    // Signature is (windowId, options) — options-first silently typechecks as a windowId
    // in some @types versions and captures the wrong window.
    dataUrl = await browser.tabs.captureVisibleTab(tab.windowId, { format: 'png' })
  } catch {
    return {
      ok: false,
      reason:
        'No permission to capture this tab. Click the Off Grid AI toolbar icon on this page first.'
    }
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
