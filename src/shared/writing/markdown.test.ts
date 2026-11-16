// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { inlineHtml, listItemsHtml, markdownHtml, markdownPlain, toMarkdown } from './markdown'

const html = (markup: string) => {
  const div = document.createElement('div')
  div.innerHTML = markup
  return div
}

// Gmail's own markup for a bulleted list with italic labels and a link.
const GMAIL_LIST = `<div>Here is the plan:</div><ul>
  <li><i>Scope:</i> the billing   fix</li>
  <li><i>Owner:</i> <b>Sam</b></li>
  <li><i>Link:</i> <a href="https://example.com/doc">the doc</a></li>
  <li><i>When:</i> Friday</li></ul><div>Thanks</div>`

describe('a line after a list', () => {
  // Standard Markdown reads a line straight after a list item as part of that item, so the
  // review panel showed 'Thanks' inside the last bullet. The box is read with a blank line after
  // the list, and that one blank line is written back as a break between blocks, not an empty line.
  it('is read with a blank line after the list, and written back as its own line', () => {
    const md = toMarkdown(html('<ul><li>a</li><li>b</li></ul><div>Thanks</div>'))
    expect(md).toBe('- a\n- b\n\nThanks')
    expect(markdownHtml(md)).toBe('<ul><li>a</li><li>b</li></ul><div>Thanks</div>')
  })

  it('keeps an empty line the person left after the list', () => {
    expect(markdownHtml('- a\n\n\nThanks')).toBe(
      '<ul><li>a</li></ul><div><br></div><div>Thanks</div>'
    )
  })
})

describe('toMarkdown', () => {
  it('reads a Gmail list with italic labels, bold and a link as light Markdown', () => {
    expect(toMarkdown(html(GMAIL_LIST))).toBe(
      [
        'Here is the plan:',
        '- *Scope:* the billing fix',
        '- *Owner:* **Sam**',
        '- *Link:* [the doc](https://example.com/doc)',
        '- *When:* Friday',
        '',
        'Thanks'
      ].join('\n')
    )
  })

  it('numbers an ordered list, keeps line breaks, and drops links it would not keep', () => {
    expect(toMarkdown(html('<ol><li>one</li><li>two</li></ol>a<br>b'))).toBe(
      '1. one\n2. two\n\na\nb'
    )
    expect(toMarkdown(html('<a href="javascript:alert(1)">x</a>'))).toBe('x')
  })

  it('reads bare list items (a selection inside a list) with the list it sits in', () => {
    const items = document.createDocumentFragment()
    items.append(...Array.from(html('<ul><li>a</li><li>b</li></ul>').firstElementChild!.children))
    expect(toMarkdown(items, 'OL')).toBe('1. a\n2. b')
    expect(toMarkdown(items.cloneNode(true), null)).toBe('- a\n- b')
  })

  it('escapes Markdown characters in the text, so they stay text', () => {
    expect(toMarkdown(html('2*3 = 6_ok'))).toBe('2\\*3 = 6\\_ok')
  })
})

describe('markdownHtml', () => {
  it('builds the list back, labels still italic, and lines as divs', () => {
    const out = html(markdownHtml(toMarkdown(html(GMAIL_LIST))))
    expect(out.querySelectorAll('ul > li')).toHaveLength(4)
    expect(Array.from(out.querySelectorAll('li > em'), (e) => e.textContent)).toEqual([
      'Scope:',
      'Owner:',
      'Link:',
      'When:'
    ])
    expect(out.querySelector('a')?.getAttribute('href')).toBe('https://example.com/doc')
    expect(out.querySelector('strong')?.textContent).toBe('Sam')
    expect(out.firstElementChild?.outerHTML).toBe('<div>Here is the plan:</div>')
  })

  it('round-trips Markdown to HTML and back unchanged', () => {
    const md = toMarkdown(html(GMAIL_LIST))
    expect(toMarkdown(html(markdownHtml(md)))).toBe(md)
  })

  it('never lets the model add markup, attributes or script links', () => {
    const out = markdownHtml('<img src=x onerror=alert(1)> [x](javascript:alert(1)) "q"')
    const div = html(out)
    expect(div.querySelector('img')).toBeNull()
    expect(div.querySelector('a')).toBeNull()
    expect(div.textContent).toContain('<img src=x onerror=alert(1)>')
    expect(inlineHtml('a & b')).toBe('a &amp; b')
  })

  it('keeps escaped characters as text and starts a new list when the kind changes', () => {
    expect(inlineHtml('2\\*3')).toBe('2*3')
    const out = html(markdownHtml('- a\n1. b\n\nc'))
    expect(out.querySelectorAll('ul > li, ol > li')).toHaveLength(2)
    expect(out.innerHTML).toContain('</ol><div>c</div>')
  })
})

describe('listItemsHtml and markdownPlain', () => {
  it('gives only the items, for a list the selection already sits in', () => {
    expect(listItemsHtml('- *a*\n- b\n')).toBe('<li><em>a</em></li><li>b</li>')
  })

  it('reads Markdown as plain text for the picker and its diff', () => {
    expect(markdownPlain('- *Scope:* the [doc](https://x.com)\n1. **two**')).toBe(
      '• Scope: the doc\n1. two'
    )
  })
})

describe('parseBlocks', () => {
  it('reads lines, blank lines and runs of list items as blocks', async () => {
    const { parseBlocks } = await import('./markdown')
    expect(parseBlocks('Hi\n\n- *a*\n- b\n1. c').map((b) => b.kind)).toEqual([
      'line',
      'blank',
      'list',
      'list'
    ])
    const list = parseBlocks('- *a* [l](https://x.com)')[0]
    expect(list).toEqual({
      kind: 'list',
      ordered: false,
      items: [
        [
          { kind: 'em', children: [{ kind: 'text', text: 'a' }] },
          { kind: 'text', text: ' ' },
          { kind: 'link', href: 'https://x.com', children: [{ kind: 'text', text: 'l' }] }
        ]
      ]
    })
  })
})
