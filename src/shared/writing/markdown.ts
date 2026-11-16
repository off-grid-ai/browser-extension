// A rich box's text as light Markdown, and back as safe HTML, so a rewrite keeps the person's
// lists, bold, italics, links and line breaks. Pure DOM reads and string building, tested on
// jsdom. Shared's markdownBlocks will replace the parsing half when it lands.
//
// The Markdown is the small set an email uses: one line per block, "- " and "1. " list items,
// **bold**, *italic*, [text](url). The HTML it builds holds only div, br, ul, ol, li, strong, em
// and a (http, https and mailto links only), with every piece of text escaped: nothing the model
// writes can add a script, a style or an attribute.

const BLOCK = /^(?:P|DIV|H[1-6]|BLOCKQUOTE|PRE|SECTION|ARTICLE|TR|TABLE|FIGURE)$/
const SAFE_LINK = /^(?:https?:|mailto:)/i

const escapeMd = (text: string) => text.replace(/([\\*_[\]`])/g, '\\$1')

function inline(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return escapeMd((node.textContent ?? '').replace(/[ \t\n\r\f]+/g, ' '))
  }
  if (!(node instanceof HTMLElement)) {
    return ''
  }
  const inner = Array.from(node.childNodes, inline).join('')
  switch (node.tagName) {
    case 'BR':
      return '\n'
    case 'B':
    case 'STRONG':
      return inner.trim() ? `**${inner}**` : inner
    case 'I':
    case 'EM':
      return inner.trim() ? `*${inner}*` : inner
    case 'A': {
      const href = node.getAttribute('href') ?? ''
      return SAFE_LINK.test(href) && inner.trim() ? `[${inner}](${href})` : inner
    }
    default:
      return inner
  }
}

function listLines(list: Element, ordered: boolean): string[] {
  return Array.from(list.children)
    .filter((li) => li.tagName === 'LI')
    .map((li, i) => `${ordered ? `${i + 1}.` : '-'} ${inline(li).trim()}`)
}

/** Blocks of a fragment or element as Markdown lines. `list` names the list that holds bare items. */
function blockLines(parent: Node, list: 'UL' | 'OL' | null): string[] {
  const lines: string[] = []
  let run = ''
  const flush = () => {
    for (const line of run.split('\n')) {
      if (line.trim()) {
        lines.push(line.trim())
      }
    }
    run = ''
  }
  for (const child of Array.from(parent.childNodes)) {
    if (child instanceof HTMLElement && (child.tagName === 'UL' || child.tagName === 'OL')) {
      flush()
      lines.push(...listLines(child, child.tagName === 'OL'))
    } else if (child instanceof HTMLElement && child.tagName === 'LI') {
      flush()
      const n = lines.filter((l) => /^\d+\. /.test(l)).length + 1
      lines.push(`${list === 'OL' ? `${n}.` : '-'} ${inline(child).trim()}`)
    } else if (child instanceof HTMLElement && BLOCK.test(child.tagName)) {
      flush()
      lines.push(...blockLines(child, null))
    } else {
      run += inline(child)
    }
  }
  flush()
  return lines
}

/** A fragment (a selection's contents) or an element as light Markdown. */
export function toMarkdown(root: Node, list: 'UL' | 'OL' | null = null): string {
  const lines = blockLines(root, list)
  // A blank line ends a list: without it Markdown reads the next line as part of the last item.
  return lines
    .map((line, i) =>
      i > 0 && LIST_ITEM.test(lines[i - 1] ?? '') && !LIST_ITEM.test(line) ? `\n${line}` : line
    )
    .join('\n')
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const INLINE = /\*\*(.+?)\*\*|\*(.+?)\*|_(.+?)_|\[([^\]]+)\]\(([^)\s]+)\)/g
const ESCAPED = /\\([\\*_[\]`])/g
const HELD = /(\d+)/g

/** One piece of a line: text, or bold, italic and link around more pieces. */
export type InlineNode =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'strong' | 'em'; readonly children: readonly InlineNode[] }
  | { readonly kind: 'link'; readonly href: string; readonly children: readonly InlineNode[] }

const restore = (text: string) =>
  text.replace(HELD, (_, code: string) => String.fromCharCode(Number(code)))

function parseHeld(raw: string): InlineNode[] {
  const out: InlineNode[] = []
  let at = 0
  const text = (t: string) => {
    if (t) {
      out.push({ kind: 'text', text: restore(t) })
    }
  }
  for (const m of raw.matchAll(INLINE)) {
    text(raw.slice(at, m.index))
    const [whole, bold, em, em2, label, href] = m
    if (bold !== undefined) {
      out.push({ kind: 'strong', children: parseHeld(bold) })
    } else if (em !== undefined || em2 !== undefined) {
      out.push({ kind: 'em', children: parseHeld(em ?? em2 ?? '') })
    } else if (label !== undefined && href && SAFE_LINK.test(href)) {
      out.push({ kind: 'link', href, children: parseHeld(label) })
    } else {
      text(whole)
    }
    at = m.index + whole.length
  }
  text(raw.slice(at))
  return out
}

/** One line's inline Markdown as pieces. Escaped characters stay text; unsafe links stay text. */
export function parseInline(md: string): InlineNode[] {
  return parseHeld(md.replace(ESCAPED, (_, c: string) => `${c.charCodeAt(0)}`))
}

function renderInline(nodes: readonly InlineNode[]): string {
  return nodes
    .map((n) => {
      if (n.kind === 'text') {
        return escapeHtml(n.text)
      }
      if (n.kind === 'link') {
        return `<a href="${escapeHtml(n.href)}">${renderInline(n.children)}</a>`
      }
      return `<${n.kind}>${renderInline(n.children)}</${n.kind}>`
    })
    .join('')
}

/** One line's inline Markdown as escaped HTML. */
export const inlineHtml = (md: string): string => renderInline(parseInline(md))

const LIST_ITEM = /^\s*(?:([-*•])|(\d+)[.)])\s+(.*)$/

/** A line, an empty line, or a run of list items of one kind. */
export type Block =
  | { readonly kind: 'line'; readonly inline: readonly InlineNode[] }
  | { readonly kind: 'blank' }
  | {
      readonly kind: 'list'
      readonly ordered: boolean
      readonly items: readonly (readonly InlineNode[])[]
    }

/** Light Markdown as blocks, for the page's HTML and the panel's rendering alike. */
export function parseBlocks(md: string): Block[] {
  const out: Block[] = []
  let afterList = false
  for (const line of md.split('\n')) {
    const item = LIST_ITEM.exec(line)
    const last = out.at(-1)
    // The one blank line that ends a list separates it from what follows; it is not an empty line.
    const separator = afterList && !item && !line.trim()
    afterList = !!item
    if (separator) {
      continue
    }
    if (item) {
      const ordered = item[2] !== undefined
      const pieces = parseInline(item[3] ?? '')
      if (last?.kind === 'list' && last.ordered === ordered) {
        out[out.length - 1] = { ...last, items: [...last.items, pieces] }
      } else {
        out.push({ kind: 'list', ordered, items: [pieces] })
      }
    } else {
      out.push(line.trim() ? { kind: 'line', inline: parseInline(line.trim()) } : { kind: 'blank' })
    }
  }
  return out
}

/** Light Markdown as safe HTML: one div per line, lists as ul and ol. */
export function markdownHtml(md: string): string {
  return parseBlocks(md)
    .map((b) => {
      if (b.kind === 'blank') {
        return '<div><br></div>'
      }
      if (b.kind === 'line') {
        return `<div>${renderInline(b.inline)}</div>`
      }
      const tag = b.ordered ? 'ol' : 'ul'
      return `<${tag}>${b.items.map((i) => `<li>${renderInline(i)}</li>`).join('')}</${tag}>`
    })
    .join('')
}

/** Only the list items of a run, for inserting into a list the selection already sits in. */
export function listItemsHtml(md: string): string {
  return md
    .split('\n')
    .map((line) => LIST_ITEM.exec(line)?.[3] ?? line.trim())
    .filter((text) => text.length > 0)
    .map((text) => `<li>${inlineHtml(text)}</li>`)
    .join('')
}

/** Light Markdown read as plain text: bullets as "•", no markers. For display and diffs. */
export function markdownPlain(md: string): string {
  return md
    .split('\n')
    .map((line) => {
      const item = LIST_ITEM.exec(line)
      const body = item ? `${item[2] !== undefined ? `${item[2]}.` : '•'} ${item[3]}` : line
      return body
        .replace(/\*\*(.+?)\*\*/g, '$1')
        .replace(/\*(.+?)\*/g, '$1')
        .replace(/_(.+?)_/g, '$1')
        .replace(/\[([^\]]+)\]\([^)\s]+\)/g, '$1')
        .replace(/\\([\\*_[\]`])/g, '$1')
    })
    .join('\n')
}
