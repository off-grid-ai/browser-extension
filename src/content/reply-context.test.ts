// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { replyContext } from './reply-context'

/** A page on `host` with these message bodies and a reply box. */
function page(
  host: string,
  bodies: string[],
  selector = 'div.a3s'
): { doc: Document; reply: HTMLElement } {
  const dom = document.implementation.createHTMLDocument('mail')
  // The page as the content script sees it: its address and its elements.
  const doc = {
    location: new URL(`https://${host}/`),
    querySelectorAll: (s: string) => dom.querySelectorAll(s)
  } as unknown as Document
  const [tag, cls] = selector.startsWith('div.') ? ['div', selector.slice(4)] : ['div', '']
  for (const text of bodies) {
    const el = dom.createElement(tag)
    if (cls) el.className = cls
    else el.setAttribute('aria-label', 'Message body')
    el.textContent = text
    dom.body.append(el)
  }
  const reply = dom.createElement('div')
  reply.contentEditable = 'true'
  dom.body.append(reply)
  return { doc, reply }
}

describe('replyContext', () => {
  it('reads the Gmail thread above the reply, oldest first', () => {
    const { doc, reply } = page('mail.google.com', [
      'First note',
      'Hi Ali, Adarsh referred me. Free next week?'
    ])
    expect(replyContext(reply, doc)).toBe(
      'First note\n\n---\n\nHi Ali, Adarsh referred me. Free next week?'
    )
  })

  it('reads Outlook on the web too', () => {
    const { doc, reply } = page(
      'outlook.office.com',
      ['Can we talk Tuesday?'],
      '[aria-label="Message body"]'
    )
    expect(replyContext(reply, doc)).toBe('Can we talk Tuesday?')
  })

  it('never reads the draft itself as the message it answers', () => {
    const { doc, reply } = page('mail.google.com', ['The message'])
    const quoted = reply.ownerDocument.createElement('div')
    quoted.className = 'a3s'
    const draft = reply.ownerDocument.createElement('div')
    draft.textContent = 'My draft'
    quoted.append(draft)
    reply.ownerDocument.body.append(quoted)
    expect(replyContext(draft, doc)).toBe('The message')
  })

  it('keeps the newest messages when a thread is long', () => {
    const { doc, reply } = page('mail.google.com', [
      'one',
      'two',
      'three',
      'four',
      'x'.repeat(5000)
    ])
    const text = replyContext(reply, doc)!
    expect(text.length).toBe(4000)
    expect(text).not.toContain('one')
  })

  it('reads nothing off a mail site', () => {
    const { doc, reply } = page('example.com', ['Some page text'])
    expect(replyContext(reply, doc)).toBeUndefined()
  })
})
