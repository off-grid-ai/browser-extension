// Markdown the way the chat shows it, for answers and for the model's thinking alike (OGAD's
// ChatMarkdown is one component for both). react-markdown renders no raw HTML by default: a
// model echoing a page's <script> comes out as text, never as markup.

import type { ReactNode } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

function ExternalLink(props: { href?: string | undefined; children?: ReactNode }) {
  return (
    <a href={props.href} target="_blank" rel="noreferrer noopener">
      {props.children}
    </a>
  )
}

export function ChatMarkdown(props: { readonly content: string; readonly className?: string }) {
  return (
    <div className={`og-md ${props.className ?? ''}`}>
      <Markdown remarkPlugins={[remarkGfm]} components={{ a: ExternalLink }}>
        {props.content}
      </Markdown>
    </div>
  )
}
