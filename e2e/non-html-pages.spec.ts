import { test, expect } from '@playwright/test'
import { extensionId, launch } from './fixtures/extension'

// An SVG or XML file opened in a tab is not an HTML document. The content script runs there
// too (all-sites access), and its shadow-root UI threw "This element does not support
// attachShadow" into the extension's error list. Synthetic files only, served by the route.

const FILES = [
  [
    'an SVG file',
    'image/svg+xml',
    '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"/>'
  ],
  [
    'an XML feed',
    'text/xml',
    '<?xml version="1.0"?><rss><channel><title>Feed</title></channel></rss>'
  ]
] as const

for (const [name, contentType, body] of FILES) {
  test(`the content script raises no error on ${name}`, async () => {
    const { context } = await launch(null, { grantAllSites: true })
    try {
      const url = `http://127.0.0.1:17893/file-${contentType.replace(/\W/g, '-')}`
      // The worker registers the all-sites script after it starts; wait for it.
      const id = await extensionId(context)
      const worker = context.serviceWorkers().find((w) => w.url().includes(id))!
      await expect
        .poll(() =>
          worker.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).length)
        )
        .toBeGreaterThan(0)
      await context.route(url, (route) => route.fulfill({ contentType, body }))
      const page = await context.newPage()
      const cdp = await context.newCDPSession(page)
      const errors: string[] = []
      const worlds: string[] = []
      cdp.on('Runtime.exceptionThrown', (e) =>
        errors.push(e.exceptionDetails.exception?.description ?? e.exceptionDetails.text)
      )
      cdp.on('Runtime.executionContextCreated', (e) => {
        if ((e.context.auxData as { type?: string } | undefined)?.type === 'isolated') {
          worlds.push(e.context.name)
        }
      })
      await cdp.send('Runtime.enable')
      await page.goto(url)
      // The content script did run here, so no error means it handled the page.
      await expect.poll(() => worlds.length).toBeGreaterThan(0)
      // The vault starts at DOMContentLoaded. After load, one CDP round trip: messages arrive
      // in order, so an exception thrown before it is already in `errors`.
      await page.waitForLoadState('load')
      await cdp.send('Runtime.evaluate', { expression: '0' })
      expect(errors).toEqual([])
    } finally {
      await context.close()
    }
  })
}
