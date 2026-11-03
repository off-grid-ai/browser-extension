// @vitest-environment jsdom
// What a press in Scribe's issue card does to the box, and what the worker is told. The real
// actions, card, field adapter and fix history run on a page (./scribe-page.fixture.tsx); only
// the worker, layout, editing commands and the clock are fakes.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { panelBrowser } from '../../integration-tests/fixtures/browser/panel-browser'
import { asked, worker } from '../../integration-tests/fixtures/scribe/desk'
import {
  closePages,
  installBrowserPage,
  issueOn,
  openPage,
  type Page,
  UNDO
} from '../../integration-tests/fixtures/scribe/page'

vi.mock('webextension-polyfill', async () => ({
  default: (await import('../../integration-tests/fixtures/browser/panel-browser')).panelBrowser
    .browser
}))

const TEXT = 'I will recieve the files tomorow.'
const RECIEVE = issueOn(TEXT, 'recieve', { replacements: ['receive', 'relieve'] })
const TOMOROW = issueOn(TEXT, 'tomorow', { replacements: ['tomorrow'] })

beforeAll(installBrowserPage)
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  panelBrowser.reset()
})
afterEach(() => {
  closePages()
  vi.useRealTimers()
})

/** The card for the word under the caret, as a click on the word opens it. */
async function openCardOn(page: Page, word: string) {
  page.caret(page.text().indexOf(word) + 2)
  await page.settle()
  page.actions.openAtCaret()
  await page.settle()
  return page.find('dialog', new RegExp(`: ${word}$`))
}

const card = (page: Page) => page.find('dialog', /^Spelling: /)

describe('the issue card', () => {
  it('accepts a fix: the word changes in the box, the worker learns it, and Cmd+Z puts it back', async () => {
    const page = await openPage({ textarea: TEXT }, { issues: [RECIEVE, TOMOROW] })
    expect(await openCardOn(page, 'recieve')).not.toBeNull()

    await page.press('Accept: receive')
    // The struck word morphs into the fix, then the fix lands.
    await page.settle(400)

    expect(page.text()).toBe('I will receive the files tomorow.')
    expect(card(page)).toBeNull()
    expect(asked('scribe.feedback')).toEqual([
      expect.objectContaining({
        rule: 'spell',
        original: 'recieve',
        suggested: 'receive',
        accepted: true
      })
    ])

    await page.key(UNDO)
    expect(page.text()).toBe(TEXT)
  })

  it('writes nothing when the word was already changed by the person', async () => {
    const page = await openPage({ textarea: TEXT }, { issues: [RECIEVE] })
    await openCardOn(page, 'recieve')
    ;(page.el as HTMLTextAreaElement).value = 'Short.'
    await page.press('Accept: receive')
    await page.settle(400)
    expect(page.text()).toBe('Short.')
    expect(asked('scribe.feedback')).toEqual([])
  })

  it('Ignore puts the card away and the word is no longer flagged', async () => {
    const page = await openPage({ textarea: TEXT }, { issues: [RECIEVE, TOMOROW] })
    await openCardOn(page, 'recieve')
    await page.press('Ignore')
    expect(card(page)).toBeNull()
    expect(page.ctx.issues.map((i) => i.id)).toEqual([TOMOROW.id])
    expect(page.text()).toBe(TEXT)
  })

  it('Close puts the card away and changes nothing', async () => {
    const page = await openPage({ textarea: TEXT }, { issues: [RECIEVE] })
    await openCardOn(page, 'recieve')
    await page.press('Close')
    expect(card(page)).toBeNull()
    expect(page.text()).toBe(TEXT)
  })

  it('Wrong says what it learned with Undo, and tells the desktop only once Undo has passed', async () => {
    const page = await openPage({ textarea: TEXT }, { issues: [RECIEVE, TOMOROW] })
    await openCardOn(page, 'recieve')
    await page.press("Wrong: don't flag this again")

    expect(page.find('button', 'Undo')).not.toBeNull()
    expect(page.ctx.issues.map((i) => i.id)).toEqual([TOMOROW.id])
    await page.settle(4999)
    expect(asked('scribe.feedback')).toEqual([])

    await page.settle(1)
    expect(asked('scribe.feedback')).toEqual([
      expect.objectContaining({ original: 'recieve', suggested: 'receive', accepted: false })
    ])
  })

  it('Undo after Wrong flags the word again and the desktop never hears of it', async () => {
    const page = await openPage({ textarea: TEXT }, { issues: [RECIEVE] })
    await openCardOn(page, 'recieve')
    await page.press("Wrong: don't flag this again")
    await page.press('Undo')
    await page.settle(6000)

    expect(card(page)).toBeNull()
    expect(page.ctx.issues.map((i) => i.id)).toEqual([RECIEVE.id])
    expect(asked('scribe.feedback')).toEqual([])
  })

  it('Add to dictionary teaches the worker the word; Undo unteaches it', async () => {
    const page = await openPage({ textarea: TEXT }, { issues: [RECIEVE] })
    await openCardOn(page, 'recieve')
    await page.press('Add to dictionary')
    expect(asked('scribe.teach')).toEqual([
      expect.objectContaining({ word: 'recieve', known: true })
    ])
    await page.press('Undo')
    expect(asked('scribe.teach').at(-1)).toEqual(
      expect.objectContaining({ word: 'recieve', known: false })
    )
  })

  it('steps to the next and previous issue', async () => {
    const page = await openPage({ textarea: TEXT }, { issues: [RECIEVE, TOMOROW] })
    await openCardOn(page, 'recieve')
    expect(page.find('button', 'Previous issue')).toHaveProperty('disabled', true)
    await page.press('Next issue')
    expect(page.find('dialog', 'Spelling: tomorow')).not.toBeNull()
    await page.press('Previous issue')
    expect(page.find('dialog', 'Spelling: recieve')).not.toBeNull()
  })

  it('Not on this site turns Scribe off here: the worker is told and nothing is flagged', async () => {
    const page = await openPage({ textarea: TEXT }, { issues: [RECIEVE] })
    await openCardOn(page, 'recieve')
    await page.press(/^Not on /)
    expect(asked('scribe.siteOff')).toHaveLength(1)
    expect(card(page)).toBeNull()
    expect(page.ctx.issues).toEqual([])
  })

  it('Review all sends the box to the side panel and puts the card away', async () => {
    const page = await openPage({ textarea: TEXT }, { issues: [RECIEVE] })
    await openCardOn(page, 'recieve')
    await page.press('Review all')
    expect(asked('scribe.review')).toEqual([expect.objectContaining({ text: TEXT })])
    expect(card(page)).toBeNull()
  })

  it('Review all from a rich box sends its Markdown too', async () => {
    const html = '<p>I will <b>recieve</b> it.</p>'
    const page = await openPage({ html }, {})
    const text = page.text()
    playIssues([issueOn(text, 'recieve', { replacements: ['receive'] })])
    page.ctx.refresh()
    await page.settle()
    page.actions.openIssue(page.ctx.issues[0]!)
    await page.settle()
    await page.press('Review all')
    expect(asked('scribe.review')).toEqual([
      expect.objectContaining({ text, markdown: expect.stringContaining('**recieve**') })
    ])
  })

  it("a click elsewhere in the box puts the word's card away", async () => {
    const page = await openPage({ textarea: TEXT }, { issues: [RECIEVE] })
    await openCardOn(page, 'recieve')
    page.caret(0)
    page.actions.openAtCaret()
    await page.settle()
    expect(card(page)).toBeNull()
  })
})

/** The worker's checker, flagging `issues` from now on. */
function playIssues(issues: ReturnType<typeof issueOn>[]) {
  const answer = worker.answer
  worker.answer = ((req: { type: string }) =>
    req.type === 'scribe.check' ? issues : answer(req as never)) as typeof worker.answer
}

describe("the card's keys, in the box", () => {
  it('Tab accepts the first fix', async () => {
    const page = await openPage({ textarea: TEXT }, { issues: [RECIEVE] })
    await openCardOn(page, 'recieve')
    const tab = await page.key({ key: 'Tab' })
    expect(tab.defaultPrevented).toBe(true)
    await page.settle(400)
    expect(page.text()).toBe('I will receive the files tomorow.')
  })

  it('Esc closes the card', async () => {
    const page = await openPage({ textarea: TEXT }, { issues: [RECIEVE] })
    await openCardOn(page, 'recieve')
    await page.key({ key: 'Escape' })
    expect(card(page)).toBeNull()
  })

  it('leaves a key pressed outside the box, or with no card open, to the page', async () => {
    const page = await openPage({ textarea: TEXT }, { issues: [RECIEVE] })
    expect((await page.key({ key: 'Tab' })).defaultPrevented).toBe(false)
    await openCardOn(page, 'recieve')
    const elsewhere = document.body.appendChild(document.createElement('input'))
    expect((await page.key({ key: 'Tab' }, elsewhere)).defaultPrevented).toBe(false)
    expect(card(page)).not.toBeNull()
  })
})

describe('a change from the side panel', () => {
  it('writes a span into the box as one undoable edit and says where it is now', async () => {
    const page = await openPage({ textarea: TEXT })
    const start = TEXT.indexOf('the files')
    const result = page.actions.applyFromPanel({
      kind: 'span',
      start,
      end: start + 9,
      expect: 'the files',
      text: 'both files'
    })
    expect(result).toEqual({
      ok: true,
      text: 'I will recieve both files tomorow.',
      span: { start, end: start + 10 }
    })
    await page.key(UNDO)
    expect(page.text()).toBe(TEXT)
  })

  it('rewrites the whole box', async () => {
    const page = await openPage({ textarea: TEXT })
    const result = page.actions.applyFromPanel({ kind: 'all', expect: TEXT, text: 'Done.' })
    expect(result).toEqual({ ok: true, text: 'Done.' })
    expect(page.text()).toBe('Done.')
  })

  it('refuses when the box no longer holds what the panel read', async () => {
    const page = await openPage({ textarea: TEXT })
    expect(
      page.actions.applyFromPanel({ kind: 'all', expect: 'something else', text: 'Done.' })
    ).toEqual({ ok: false, reason: 'changed' })
    expect(page.text()).toBe(TEXT)
  })

  it('refuses formatted text for a plain box', async () => {
    const page = await openPage({ textarea: TEXT })
    expect(
      page.actions.applyFromPanel({ kind: 'formatted', expect: TEXT, markdown: '**Done.**' })
    ).toEqual({ ok: false, reason: 'changed' })
    expect(page.text()).toBe(TEXT)
  })

  it('writes into the box the person asked from, even one Scribe stays out of unasked', async () => {
    const page = await openPage({ textarea: TEXT })
    const rename = document.body.appendChild(document.createElement('input'))
    rename.setAttribute('aria-label', 'Rename')
    rename.value = 'q3 report draft'
    rename.focus()
    expect(
      page.actions.applyFromPanel({
        kind: 'span',
        start: 0,
        end: 9,
        expect: 'q3 report',
        text: 'Q3 Report'
      })
    ).toEqual({ ok: true, text: 'Q3 Report draft', span: { start: 0, end: 9 } })
    expect(rename.value).toBe('Q3 Report draft')
    expect(page.text()).toBe(TEXT)
  })

  it('never writes into a secret the person is in: the last box Scribe checked keeps the fix', async () => {
    const page = await openPage({ textarea: TEXT })
    const secret = document.body.appendChild(document.createElement('input'))
    secret.type = 'password'
    secret.value = 'hunter2'
    secret.focus()
    page.actions.applyFromPanel({ kind: 'all', expect: TEXT, text: 'Done.' })
    expect(secret.value).toBe('hunter2')
    expect(page.text()).toBe('Done.')
  })

  it('says the box is gone once it left the page', async () => {
    const page = await openPage({ textarea: TEXT })
    page.el.remove()
    expect(page.actions.applyFromPanel({ kind: 'all', expect: TEXT, text: 'x' })).toEqual({
      ok: false,
      reason: 'gone'
    })
  })

  it('writes formatted Markdown into a rich box, all of it or a part', async () => {
    const page = await openPage({ html: '<p>First line here.</p><p>Second line here.</p>' })
    const before = page.text()
    const part = page.actions.applyFromPanel({
      kind: 'formatted',
      start: 0,
      end: before.indexOf('\n'),
      expect: 'First line here.',
      markdown: 'First line, **bold**.'
    })
    expect(part).toMatchObject({ ok: true, markdown: expect.stringContaining('**bold**') })
    expect(page.el.querySelector('b, strong')?.textContent).toBe('bold')

    const all = page.actions.applyFromPanel({
      kind: 'formatted',
      expect: page.text(),
      markdown: '- one\n- two'
    })
    expect(all).toMatchObject({ ok: true, text: expect.stringContaining('one') })
    expect(Array.from(page.el.querySelectorAll('li'), (li) => li.textContent)).toEqual([
      'one',
      'two'
    ])
  })
})
