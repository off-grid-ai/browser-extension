// @vitest-environment jsdom
// Scribe's rewrite picker on a page: versions stream in from the desktop's model, "Another
// version" asks for the next, Replace writes over the span as one undoable edit, and a failure
// always offers the next step. Real rewriter, picker, field adapter and fix history
// (./scribe-page.fixture.tsx); the worker, layout, editing commands and clock are fakes.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { panelBrowser } from '../../integration-tests/fixtures/browser/panel-browser'
import { asked, type DeskScript } from '../../integration-tests/fixtures/scribe/desk'
import {
  closePages,
  installBrowserPage,
  issueOn,
  openPage,
  UNDO,
  type Page
} from '../../integration-tests/fixtures/scribe/page'

vi.mock('webextension-polyfill', async () => ({
  default: (await import('../../integration-tests/fixtures/browser/panel-browser')).panelBrowser
    .browser
}))

const TEXT = 'We shiped the fix. It is live now.'
const SHIPED = issueOn(TEXT, 'shiped', { replacements: ['shipped'] })

beforeAll(installBrowserPage)
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  panelBrowser.reset()
})
afterEach(() => {
  closePages()
  vi.useRealTimers()
})

const picker = (page: Page) => page.find('dialog', 'Rewrite')
const version = (page: Page) => page.find('group', /^Version \d+ of \d+$/)

/** The issue card's own Rewrite button: the whole box, nothing selected. */
async function rewriteFromCard(text: string, script: DeskScript): Promise<Page> {
  const page = await openPage({ textarea: text }, { issues: [SHIPED], ...script })
  page.actions.openIssue(page.ctx.issues[0]!)
  await page.settle()
  await page.press('Rewrite')
  return page
}

describe('the rewrite picker', () => {
  it('streams a version in as it is written, then Replace writes it over the box', async () => {
    const page = await rewriteFromCard(TEXT, {
      versions: [['We shipped ', 'the fix; it is live.']]
    })
    expect(picker(page)).not.toBeNull()
    expect(asked('scribe.rewriteStart')).toEqual([expect.objectContaining({ text: TEXT })])
    // The first piece shows as soon as it lands, still being written.
    expect(version(page)?.textContent).toContain('We shipped')
    expect(version(page)?.getAttribute('aria-busy')).toBe('true')
    expect(page.find('button', 'Replace')).toHaveProperty('disabled', true)

    await page.settle(100)
    expect(version(page)?.getAttribute('aria-busy')).toBeNull()
    await page.press('Replace')

    expect(page.text()).toBe('We shipped the fix; it is live.')
    expect(picker(page)).toBeNull()
    await page.key(UNDO)
    expect(page.text()).toBe(TEXT)
  })

  it('asks for another version with the ones so far, up to three', async () => {
    const page = await rewriteFromCard(TEXT, {
      versions: [['One.'], ['Two.'], ['Three.']]
    })
    await page.press('Another version')
    expect(asked('scribe.rewriteStart')[1]).toEqual(
      expect.objectContaining({ text: TEXT, previous: ['One.'] })
    )
    expect(page.find('group', 'Version 2 of 2')?.textContent).toContain('Two.')

    await page.press('Another version')
    expect(page.find('group', 'Version 3 of 3')?.textContent).toContain('Three.')
    // Three is the most: no more to ask for.
    expect(page.find('button', 'Another version')).toBeNull()
    await page.press('Replace')
    expect(page.text()).toBe('Three.')
  })

  it('flips back to an earlier version, and Replace writes that one', async () => {
    const page = await rewriteFromCard(TEXT, { versions: [['One.'], ['Two.']] })
    await page.press('Another version')
    await page.press('Previous version')
    expect(page.find('group', 'Version 1 of 2')?.textContent).toContain('One.')
    await page.press('Replace')
    expect(page.text()).toBe('One.')
  })

  it('a version from an older desktop comes whole', async () => {
    const page = await rewriteFromCard(TEXT, { versions: [{ whole: 'All at once.' }] })
    expect(version(page)?.textContent).toContain('All at once.')
    await page.press('Replace')
    expect(page.text()).toBe('All at once.')
  })

  it('leaves the box alone when the person changed it since the version was asked for', async () => {
    const page = await rewriteFromCard(TEXT, { versions: [['Better.']] })
    ;(page.el as HTMLTextAreaElement).value = 'I typed over it.'
    await page.press('Replace')
    expect(page.text()).toBe('I typed over it.')
    expect(picker(page)).toBeNull()
  })

  it('Close stops the stream on the desktop and changes nothing', async () => {
    const page = await rewriteFromCard(TEXT, { versions: [['Half ', 'done.']] })
    await page.press('Close')
    expect(asked('scribe.rewriteCancel')).toEqual([expect.objectContaining({ id: 'v0' })])
    await page.settle(500)
    expect(page.text()).toBe(TEXT)
    expect(picker(page)).toBeNull()
  })

  it('a changed request starts over with it, stopping the version on its way', async () => {
    const page = await rewriteFromCard(TEXT, {
      versions: [['Half ', 'done.'], ['- We shipped the fix\n- It is live']]
    })
    await page.settle(50)
    await page.press(/Lay out/, 'switch')
    expect(asked('scribe.rewriteCancel')).toEqual([expect.objectContaining({ id: 'v0' })])
    expect(asked('scribe.rewriteStart')[1]).toEqual(
      expect.objectContaining({ text: TEXT, layout: 'lay-out' })
    )
    await page.settle(100)
    await page.press('Replace')
    expect(page.text()).toBe('- We shipped the fix\n- It is live')
  })

  it('rewrites only the selection when text is selected', async () => {
    const page = await openPage({ textarea: TEXT }, { issues: [SHIPED], versions: [['It ships.']] })
    const start = TEXT.indexOf('It is')
    ;(page.el as HTMLTextAreaElement).setSelectionRange(start, TEXT.length)
    page.actions.openIssue(page.ctx.issues[0]!)
    await page.settle()
    await page.press('Rewrite')
    expect(asked('scribe.rewriteStart')).toEqual([
      expect.objectContaining({ text: 'It is live now.' })
    ])
    await page.press('Replace')
    expect(page.text()).toBe('We shiped the fix. It ships.')
  })
})

describe('when no version comes', () => {
  it('Desktop not running: Open Off Grid opens the app', async () => {
    const page = await rewriteFromCard(TEXT, { versions: [{ fail: 'offline' }] })
    expect(page.find('status', /.+/)).not.toBeNull()
    await page.press('Open Off Grid AI')
    expect(page.followed).toEqual(['offgrid://open'])
    expect(asked('scribe.openDesktop')).toEqual([])
    expect(picker(page)).toBeNull()
  })

  it('never paired: Open Off Grid opens the pairing screen too', async () => {
    const page = await rewriteFromCard(TEXT, { versions: [{ fail: 'no_model' }] })
    page.ctx.state = { state: 'away', reason: 'not_paired' }
    await page.press('Open Off Grid AI')
    expect(page.followed).toEqual(['offgrid://open'])
    expect(asked('scribe.openDesktop')).toEqual([expect.objectContaining({ isTrusted: false })])
  })

  it('a failed version offers Try again, which asks again', async () => {
    const page = await rewriteFromCard(TEXT, { versions: [{ fail: 'failed' }, ['Second try.']] })
    await page.press('Try again')
    expect(asked('scribe.rewriteStart')).toHaveLength(2)
    expect(version(page)?.textContent).toContain('Second try.')
  })

  it('a stream that breaks mid-version keeps none of it', async () => {
    const page = await rewriteFromCard(TEXT, { versions: [['Half ', 'done.']] })
    const answer = panelBrowser.worker.answer
    panelBrowser.worker.answer = ((req: { type: string }) =>
      req.type === 'scribe.rewriteRead'
        ? { text: '', length: 5, done: true, reset: false, failure: 'failed' }
        : answer(req as never)) as typeof answer
    await page.settle(100)
    expect(version(page)).toBeNull()
    expect(page.find('button', 'Try again')).not.toBeNull()
  })

  it('opens no picker on an empty box', async () => {
    const page = await openPage({ textarea: '   ' }, { issues: [] })
    page.ctx.state = { state: 'on', allSites: true }
    page.actions.chip.improve()
    page.actions.selected.open()
    await page.settle()
    expect(picker(page)).toBeNull()
    expect(asked('scribe.rewriteStart')).toEqual([])
  })
})

describe('in a rich box', () => {
  it('sends the span as Markdown and writes the version back formatted', async () => {
    const html = '<p>We <b>shiped</b> the fix.</p><p>Thanks</p>'
    const page = await openPage({ html }, { versions: [['We **shipped** it.']] })
    const text = page.text()
    const issue = issueOn(text, 'shiped', { replacements: ['shipped'] })
    const answer = panelBrowser.worker.answer
    panelBrowser.worker.answer = ((req: { type: string }) =>
      req.type === 'scribe.check' ? [issue] : answer(req as never)) as typeof answer
    page.ctx.refresh()
    await page.settle()
    // The first paragraph selected, as a person drags over it.
    const p = page.el.querySelector('p')!
    const range = document.createRange()
    range.setStart(p.firstChild!, 0)
    range.setEnd(p.lastChild!, p.lastChild!.textContent!.length)
    document.getSelection()!.removeAllRanges()
    document.getSelection()!.addRange(range)

    page.actions.openIssue(page.ctx.issues[0]!)
    await page.settle()
    await page.press('Rewrite')
    expect(asked('scribe.rewriteStart')).toEqual([
      expect.objectContaining({ text: 'We **shiped** the fix.', markdown: true })
    ])
    await page.press('Replace')
    expect(page.text()).toBe('We shipped it.\nThanks\n')
    expect(page.el.querySelector('b, strong')?.textContent).toBe('shipped')
  })
})
