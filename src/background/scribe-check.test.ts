import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WORD_LIST_PATH } from '@shared/writing/contracts'
import { panelBrowser } from '../../integration-tests/fixtures/browser/panel-browser'
import { WORD_LIST } from '../../vite.siblings'

// Outside the extension only: the browser (runtime.getURL) and its fetch of a file packed in the
// extension. The fetch serves the real word list the build ships beside background.js; the
// worker's checker and the writing engine run for real.
vi.mock('webextension-polyfill', async () => ({
  default: (await import('../../integration-tests/fixtures/browser/panel-browser')).panelBrowser
    .browser
}))

const PACKED = panelBrowser.browser.runtime.getURL('')

/** The extension's own files, as the browser serves them to its worker. */
function packedFiles(files: Record<string, () => string>) {
  vi.stubGlobal('fetch', async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const file = url.startsWith(PACKED) ? files[url.slice(PACKED.length)] : undefined
    if (!file) throw new TypeError('Failed to fetch')
    return new Response(file())
  })
}

async function freshWorker() {
  vi.resetModules()
  return import('./scribe-check')
}

beforeEach(() => {
  panelBrowser.reset()
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe("the worker's live check", () => {
  it('flags a misspelt word from the shipped word list, with the fix first', async () => {
    packedFiles({ [WORD_LIST_PATH]: () => readFileSync(WORD_LIST, 'utf8') })
    const { liveCheck } = await freshWorker()
    const text = 'I saw teh cat yesterday.'
    const issues = await liveCheck(text)
    const teh = issues.find((i) => text.slice(i.start, i.end) === 'teh')
    expect(teh?.category).toBe('spelling')
    expect(teh?.replacements[0]).toBe('the')
    // A sentence of real words reads clean.
    expect(await liveCheck('I saw the cat yesterday.')).toEqual([])
  })

  it('keeps one checker for the worker, and words taught to it are never flagged', async () => {
    packedFiles({ [WORD_LIST_PATH]: () => readFileSync(WORD_LIST, 'utf8') })
    const { liveCheck, liveEngine } = await freshWorker()
    expect(liveEngine()).toBe(liveEngine())
    const text = 'Please ask zorblaxx about it.'
    const flagged = async () =>
      (await liveCheck(text)).some((i) => text.slice(i.start, i.end) === 'zorblaxx')
    expect(await flagged()).toBe(true)
    liveEngine().teach('zorblaxx', true)
    expect(await flagged()).toBe(false)
    liveEngine().teach('zorblaxx', false)
    expect(await flagged()).toBe(true)
    liveEngine().setWords(['zorblaxx'])
    expect(await flagged()).toBe(false)
  })

  it('still checks the rules when the word list cannot be read, and spells nothing', async () => {
    packedFiles({})
    const { liveCheck } = await freshWorker()
    expect(await liveCheck('I saw teh cat yesterday.')).toEqual([])
    const rules = (await liveCheck('this is is a test.')).map((i) => i.rule)
    expect(rules).toEqual(expect.arrayContaining(['sentence-capitalization', 'repeated-word']))
  })
})
