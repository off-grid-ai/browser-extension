// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://docs.google.com/document/d/1/edit"}
// Scribe on Google Docs, which draws its text on a canvas: nothing to read, so Scribe neither
// loads nor draws there (rewrite is from the right-click menu and the panel). Only the browser is
// faked: the in-memory one from integration-tests/fixtures/browser, which records what the page
// asked the worker.
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { panelBrowser } from '../../integration-tests/fixtures/browser/panel-browser'

vi.mock('webextension-polyfill', async () => {
  const { panelBrowser: b } = await import('../../integration-tests/fixtures/browser/panel-browser')
  const onMessage = { addListener: () => undefined, removeListener: () => undefined }
  return { default: { ...b.browser, runtime: { ...b.browser.runtime, onMessage } } }
})

// Load Scribe's module tree up front (it only defines; the entry starts it), so the test is not
// charged the cold transform and timed out on a busy machine.
beforeAll(async () => {
  await import('./scribe')
}, 60_000)

describe('Scribe on a Google Docs document', () => {
  it('asks the worker for nothing and draws nothing when a box there is focused', async () => {
    panelBrowser.reset()
    panelBrowser.worker.answer = () => ({ state: 'on', allSites: true })
    const box = document.body.appendChild(document.createElement('textarea'))
    const { watchForScribe } = await import('./scribe-loader')
    watchForScribe()
    await import('./scribe-entry')

    box.focus()
    box.value = 'I think teh plan'
    box.dispatchEvent(new InputEvent('input', { bubbles: true }))

    // On any other page this focus asks for Scribe and its state at once (scribe-page.test.ts).
    expect(panelBrowser.worker.requests()).toEqual([])
    expect(document.querySelector('offgrid-scribe')).toBeNull()
  })
})
