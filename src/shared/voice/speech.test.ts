import { describe, it, expect } from 'vitest'
import { speakableText } from './speech'
import { MAX_SPEAK_TEXT_CHARS } from '../bridge/limits'
describe('speech text', () => {
  it('strips markdown, links and code blocks', () => {
    expect(
      speakableText(
        '# Title\n**Bold** _em_ `code` [link](https://x) | ~~gone~~\n- one\n1. two\n```js\nx\n``` ![alt](x)'
      )
    ).toBe('Title Bold em code link gone one two')
  })
  it('keeps long text intact so the caller can refuse it', () => {
    const text = 'x'.repeat(MAX_SPEAK_TEXT_CHARS + 1)
    expect(speakableText(text)).toBe(text)
  })
})
