// The page's underlines: the ui-library's own `.ogs-underline` boxes, one per line of each issue.
// A line already shown keeps its node and is marked [data-drawn], so it does not draw in again on
// every update; only a new issue's lines draw in. The lit issue (the pointer on its word, or on
// its card, through the ui-library's conductor) is marked [data-hover].

import type { IssueCategory } from '@shared/writing/issue'
import { toScribeCategory } from '@shared/writing/issue'
import type { Rect } from '@shared/writing/geometry'

export interface Underline {
  /** The issue it marks: one issue may span several lines. */
  readonly id: string
  readonly rect: Rect
  readonly category: IssueCategory
  /** The pointer is on its word. */
  readonly hover?: boolean
  /** Its card is open. */
  readonly active?: boolean
}

export interface UnderlineLayer {
  draw(next: readonly Underline[]): void
  /** The issue the ui-library's conductor lit, or null. */
  light(issueId: string | null): void
}

const place = (node: HTMLElement, r: Rect) => {
  node.style.left = `${Math.round(r.left)}px`
  node.style.top = `${Math.round(r.top)}px`
  node.style.width = `${Math.round(r.width)}px`
  node.style.height = `${Math.round(r.height)}px`
}

const flag = (node: HTMLElement, name: 'hover' | 'active' | 'drawn', on: boolean) => {
  if (on) {
    node.dataset[name] = ''
  } else {
    delete node.dataset[name]
  }
}

export function createUnderlines(container: HTMLElement): UnderlineLayer {
  let nodes = new Map<string, HTMLElement>()
  let shown: readonly Underline[] = []
  let lit: string | null = null

  const paintHover = () => {
    shown.forEach((u, i) => {
      const node = container.children[i]
      if (node instanceof HTMLElement) {
        flag(node, 'hover', u.hover === true || u.id === lit)
      }
    })
  }

  return {
    draw(next) {
      const seen = new Map<string, number>()
      const kept = new Map<string, HTMLElement>()
      const children = next.map((u) => {
        // One key per line of an issue: its id and which of its lines this is.
        const line = seen.get(u.id) ?? 0
        seen.set(u.id, line + 1)
        const key = `${u.id}:${line}`
        const old = nodes.get(key)
        const node = old ?? document.createElement('div')
        node.className = 'ogs-underline'
        node.dataset.issue = u.id
        node.dataset.category = toScribeCategory(u.category)
        flag(node, 'drawn', old !== undefined)
        flag(node, 'active', u.active === true)
        place(node, u.rect)
        kept.set(key, node)
        return node
      })
      container.replaceChildren(...children)
      nodes = kept
      shown = next
      paintHover()
    },
    light(issueId) {
      lit = issueId
      paintHover()
    }
  }
}
