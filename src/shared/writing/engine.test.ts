// The live engine over @offgrid/writing with its real word list, read from disk as the worker
// reads it from the extension. Nothing is faked.
import { readFileSync } from 'fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { setEnglishDictionarySource } from '@offgrid/writing'
import { WORD_LIST } from '../../../vite.siblings'
import { createLiveEngine } from './engine'

beforeAll(() => setEnglishDictionarySource(async () => readFileSync(WORD_LIST, 'utf8')))

const flagged = (text: string, found: { start: number; end: number }[]) =>
  found.map((i) => text.slice(i.start, i.end))

describe('createLiveEngine', () => {
  it('flags spelling and grammar once the word list is in', async () => {
    const engine = createLiveEngine()
    await engine.ready()
    const text = 'I think the the plan works. Teh deadline is close.'
    expect(flagged(text, engine.check(text))).toEqual(expect.arrayContaining(['the the', 'Teh']))
  })

  it("never flags the person's own words, and forgets one taken back", async () => {
    const engine = createLiveEngine()
    await engine.ready()
    // A misspelling with a fix: the engine flags only words it can suggest one for.
    const text = 'I will recieve it today.'
    expect(flagged(text, engine.check(text))).toContain('recieve')
    engine.setWords(['recieve'])
    expect(flagged(text, engine.check(text))).not.toContain('recieve')
    engine.teach('recieve', false)
    expect(flagged(text, engine.check(text))).toContain('recieve')
    engine.teach('recieve', true)
    expect(flagged(text, engine.check(text))).not.toContain('recieve')
  })
})
