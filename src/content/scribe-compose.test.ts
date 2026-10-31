// @vitest-environment jsdom
// Scribe on a Gmail-shaped compose body, end to end below the UI: the real reader, the real
// engine with its real word list, the real rich adapter. Only execCommand is faked (jsdom has no
// editing), behaving as a browser's insertText.
import { readFileSync } from 'fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { setEnglishDictionarySource } from '@offgrid/writing'
import { createLiveEngine, type WritingEngine } from '@shared/writing/engine'
import { rangeFor, readRichText } from '@shared/writing/rich-text'
import { WORD_LIST } from '../../vite.siblings'
import { adapterFor } from './scribe-fields'

const COMPOSE = `<div dir="ltr">Hi Sam,
      <div>I will recieve the files tomorow and send the <b>teh</b> notes.</div>
      <div>It is definately on track.</div>
  <div><br></div>
  <div class="gmail_signature" data-smartmail="gmail_signature">
    <div><b>Ali</b> | CTO, Wednesday</div>
    <ul><li>Tell me what’s next,
      and we’ll get specific.</li>
      <li><b>Outcome-based,</b> fixed-price builds
        in weeks, from day one.</li></ul>
    <table><tr><td>The team</td><td>has shipped</td></tr></table>
  </div>
</div>`

// A clean email with curly quotes and inline formatting, about 100 words.
const CLEAN = `<div>Hi team,<div>Here’s where we are. We’ve shipped the <b>billing</b> fix, and it’s
  live for every account. Tomorrow we’ll start on the <i>export</i> work; I don’t expect surprises,
  but I’ll flag anything that slips.</div><div>Two asks: please review the release notes by Friday,
  and tell me if your team can’t make the demo. The deck is in the shared folder.</div>
  <ul><li>Billing fix: done</li><li>Export: starts tomorrow</li><li>Demo: Thursday at noon</li></ul>
  <div>Thanks for the quick turnaround this week.</div></div>`

let engine: WritingEngine

beforeAll(async () => {
  setEnglishDictionarySource(async () => readFileSync(WORD_LIST, 'utf8'))
  engine = createLiveEngine()
  await engine.ready()
  document.execCommand = ((command: string, _ui?: boolean, text = '') => {
    if (command !== 'insertText') {
      return false
    }
    const range = document.getSelection()!.getRangeAt(0)
    range.deleteContents()
    range.insertNode(document.createTextNode(text))
    ;(document.activeElement as HTMLElement).normalize()
    return true
  }) as typeof document.execCommand
})

const compose = (html: string) => {
  document.body.innerHTML = `<div id="b" contenteditable="true">${html}</div>`
  return document.getElementById('b')!
}

const flagged = (text: string) => engine.check(text).map((i) => text.slice(i.start, i.end))

describe('Scribe on a compose body with an inline-formatted signature', () => {
  it('flags the four misspellings and nothing in the signature or around formatting', () => {
    const text = readRichText(compose(COMPOSE)).text
    expect(flagged(text).sort()).toEqual(['definately', 'recieve', 'teh', 'tomorow'])
  })

  it('flags nothing in a clean email with curly apostrophes, bold, italics and a list', () => {
    expect(flagged(readRichText(compose(CLEAN)).text)).toEqual([])
  })

  it('after one fix, finds the other misspellings again, each at its own word', () => {
    const el = compose(COMPOSE)
    const field = adapterFor(el, 'rich', () => document.body)
    const first = engine
      .check(field.text())
      .find((i) => field.text().slice(i.start, i.end) === 'recieve')!
    expect(field.replace(first.start, first.end, first.replacements[0]!)).toBe(true)

    const text = field.text()
    const again = engine.check(text)
    expect(again.map((i) => text.slice(i.start, i.end)).sort()).toEqual([
      'definately',
      'teh',
      'tomorow'
    ])
    const rich = readRichText(el)
    for (const issue of again) {
      expect(rangeFor(rich, issue.start, issue.end)?.toString()).toBe(
        text.slice(issue.start, issue.end)
      )
    }
  })
})
