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
  return blockLines(root, list).join('\n')
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const INLINE = /\*\*(.+?)\*\*|\*(.+?)\*|_(.+?)_|\[([^\]]+)\]\(([^)\s]+)\)/g

/** One line's inline Markdown as escaped HTML. */
export function inlineHtml(md: string): string {
  let out = ''
  let at = 0
  const raw = md.replace(/\\([\\*_[\]`])/g, (_, c: string) => `\uE000${c.charCodeAt(0)}\uE000`)
  for (const m of raw.matchAll(INLINE)) {
    out += escapeHtml(raw.slice(at, m.index))
    const [, bold, em, em2, label, href] = m
    if (bold !== undefined) {
      out += `<strong>${inlineHtml(bold)}</strong>`
    } else if (em !== undefined || em2 !== undefined) {
      out += `<em>${inlineHtml(em ?? em2 ?? '')}</em>`
    } else if (label !== undefined && href && SAFE_LINK.test(href)) {
      out += `<a href="${escapeHtml(href)}">${inlineHtml(label)}</a>`
    } else {
      out += escapeHtml(m[0])
    }
    at = m.index + m[0].length
  }
  out += escapeHtml(raw.slice(at))
  return out.replace(/\uE000(\d+)\uE000/g, (_, code: string) =>
    escapeHtml(String.fromCharCode(Number(code)))
  )
}

const LIST_ITEM = /^\s*(?:([-*•])|(\d+)[.)])\s+(.*)$/

interface ListRun {
  readonly ordered: boolean
  readonly items: string[]
}

/** Light Markdown as safe HTML: one div per line, lists as ul and ol. */
export function markdownHtml(md: string): string {
  const out: string[] = []
  let list: ListRun | null = null
  const close = () => {
    if (list) {
      const tag = list.ordered ? 'ol' : 'ul'
      out.push(`<${tag}>${list.items.map((i) => `<li>${inlineHtml(i)}</li>`).join('')}</${tag}>`)
      list = null
    }
  }
  for (const line of md.split('\n')) {
    const item = LIST_ITEM.exec(line)
    if (item) {
      const ordered = item[2] !== undefined
      if (!list || list.ordered !== ordered) {
        close()
        list = { ordered, items: [] }
      }
      list.items.push(item[3] ?? '')
      continue
    }
    close()
    out.push(line.trim() ? `<div>${inlineHtml(line.trim())}</div>` : '<div><br></div>')
  }
  close()
  return out.join('')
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
