// Scribe on a synthetic page with the panel paired to the stub desktop, and the two things a
// person does that Playwright cannot do directly: select text the way a drag does, and pick
// "Rewrite with Off Grid AI" from the browser's own context menu. Test-only.

import { expect, type BrowserContext, type Page } from '@playwright/test'
import type { StubGateway } from './gateway'
import { extensionId, launch, pageWithPanel, pairPanel } from './extension'

export const PAGES = 'http://127.0.0.1:7878/pages'

export interface ScribePage {
  readonly context: BrowserContext
  readonly gateway: StubGateway | null
  readonly page: Page
  readonly panel: Page
}

/** A page with all-sites access and a paired panel, wide enough for Scribe's chip gutter. */
export async function openScribePage(file: string): Promise<ScribePage> {
  const { context, gateway } = await launch('ok', { grantAllSites: true })
  const opened = await pageWithPanel(context, `${PAGES}/${file}`)
  const pairing = opened.panel.getByRole('button', { name: 'Pair with desktop' })
  await expect(pairing.or(opened.panel.getByRole('textbox', { name: 'Message' }))).toBeVisible()
  if (await pairing.isVisible()) {
    await pairPanel(opened.panel)
  }
  // The content script is registered for every page once the worker is up: load it again.
  await opened.page.reload()
  // Wide enough for the chip's gutter beside the field (the ui-library's placement).
  await opened.page.setViewportSize({ width: 1280, height: 640 })
  return { context, gateway, ...opened }
}

/** Select from the start of `from` to the end of `to` inside `box`, as a drag would. */
export async function selectIn(page: Page, box: string, from: string, to: string): Promise<void> {
  await page.evaluate(
    ([sel, a, b]: readonly [string, string, string]) => {
      const root = document.querySelector(sel) as HTMLElement
      root.focus()
      if (root instanceof HTMLTextAreaElement || root instanceof HTMLInputElement) {
        root.setSelectionRange(root.value.indexOf(a), root.value.indexOf(b) + b.length)
        return
      }
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      const range = document.createRange()
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const text = n.textContent ?? ''
        if (text.includes(a) && range.collapsed) {
          range.setStart(n, text.indexOf(a))
        }
        if (text.includes(b)) {
          range.setEnd(n, text.indexOf(b) + b.length)
        }
      }
      document.getSelection()!.removeAllRanges()
      document.getSelection()!.addRange(range)
    },
    [box, from, to] as const
  )
}

/**
 * What "Rewrite with Off Grid AI" does in the worker (background/shortcuts.ts): read the
 * selection from the frame the menu opened in, then hand the panel its route. Playwright cannot
 * open the browser's own context menu, so the worker is asked the same way here.
 */
export async function rewriteFromMenu(context: BrowserContext, file: string): Promise<void> {
  const id = await extensionId(context)
  const worker = context.serviceWorkers().find((w) => w.url().includes(`${id}/background.js`))!
  await worker.evaluate(async (name) => {
    const [tab] = await chrome.tabs.query({ url: `*://*/pages/${name}` })
    const reply = (await chrome.tabs.sendMessage(
      tab!.id!,
      { source: 'offgrid', payload: { type: 'scribe.focused' } },
      { frameId: 0 }
    )) as { payload: { text: string; markdown?: string; span?: object; editable?: false } }
    const read = reply.payload
    await chrome.storage.session.set({
      'offgrid.panel-route.v1': {
        view: 'writing',
        text: read.text,
        markdown: read.markdown,
        ...(read.editable === false
          ? {}
          : { target: { tabId: tab!.id, frameId: 0 }, span: read.span }),
        rewrite: true,
        at: Date.now()
      }
    })
  }, file)
}

/**
 * Whether Scribe's bundle is in the page. The watcher asks the worker to load it the first time a
 * box Scribe checks gets focus, and only then (content/scribe-loader.ts). Read from the
 * extension's own isolated world, through the worker. Call it after the focus: a load that focus
 * asked for was sent to the worker before this call, and is answered first.
 */
export async function scribeLoaded(context: BrowserContext, file: string): Promise<boolean> {
  const id = await extensionId(context)
  const worker = context.serviceWorkers().find((w) => w.url().includes(`${id}/background.js`))!
  return worker.evaluate(async (name) => {
    const [tab] = await chrome.tabs.query({ url: `*://*/pages/${name}` })
    const [run] = await chrome.scripting.executeScript({
      target: { tabId: tab!.id!, frameIds: [0] },
      func: () => (globalThis as Record<string, unknown>).__offgridScribeReady === true
    })
    return run?.result === true
  }, file)
}
