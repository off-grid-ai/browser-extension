// The page field's text as it looks there: paragraphs, bullets, numbers, bold, italics and links,
// read-only. Built as React elements from the light Markdown (shared/writing/markdown.ts), never
// as HTML, so nothing in the text can become markup.

import type { Block, InlineNode } from '@shared/writing/markdown'
import { parseBlocks } from '@shared/writing/markdown'

function Inline({ nodes }: { readonly nodes: readonly InlineNode[] }) {
  return nodes.map((n, i) => {
    if (n.kind === 'text') {
      return <span key={i}>{n.text}</span>
    }
    if (n.kind === 'link') {
      return (
        <a
          key={i}
          href={n.href}
          target="_blank"
          rel="noreferrer"
          className="text-primary underline"
        >
          <Inline nodes={n.children} />
        </a>
      )
    }
    const Tag = n.kind
    return (
      <Tag key={i}>
        <Inline nodes={n.children} />
      </Tag>
    )
  })
}

function BlockView({ block }: { readonly block: Block }) {
  if (block.kind === 'blank') {
    return <div className="h-3" aria-hidden="true" />
  }
  if (block.kind === 'line') {
    return (
      <p>
        <Inline nodes={block.inline} />
      </p>
    )
  }
  const List = block.ordered ? 'ol' : 'ul'
  return (
    <List className={`pl-5 ${block.ordered ? 'list-decimal' : 'list-disc'}`}>
      {block.items.map((item, i) => (
        <li key={i}>
          <Inline nodes={item} />
        </li>
      ))}
    </List>
  )
}

export function FormattedText(props: { readonly markdown: string; readonly label: string }) {
  return (
    <section
      aria-label={props.label}
      className="max-h-60 overflow-y-auto rounded-md border border-border-light bg-surface/60 p-2 text-meta text-text"
    >
      {parseBlocks(props.markdown).map((block, i) => (
        <BlockView key={i} block={block} />
      ))}
    </section>
  )
}
