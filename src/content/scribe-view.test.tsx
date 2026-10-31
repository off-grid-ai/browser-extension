// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ScribeRoot } from '@offgrid/operator-ui/scribe'
import { CardBody } from './scribe-view'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

afterEach(() => {
  document.body.innerHTML = ''
})

describe('the issue card', () => {
  it("offers Rewrite and Review all as the card's own buttons, inside the card", async () => {
    const host = document.body.appendChild(document.createElement('div'))
    const noop = () => undefined
    const onRewrite = vi.fn()
    const onReviewAll = vi.fn()
    await act(async () => {
      createRoot(host).render(
        <ScribeRoot injectStyles={false}>
          <CardBody
            body={{
              kind: 'issue',
              props: {
                issue: {
                  id: '1',
                  category: 'correctness',
                  original: 'teh',
                  replacements: ['the'],
                  reason: 'Spelling'
                },
                onAccept: noop,
                onIgnore: noop,
                onDismiss: noop,
                onWrong: noop,
                onRewrite,
                onReviewAll
              }
            }}
          />
        </ScribeRoot>
      )
    })
    const card = host.querySelector('.ogs-card')!
    const rewrite = card.querySelector<HTMLButtonElement>('button[aria-label="Rewrite"]')
    const review = card.querySelector<HTMLButtonElement>('button[aria-label="Review all"]')
    expect(rewrite).not.toBeNull()
    expect(review).not.toBeNull()
    await act(async () => {
      rewrite!.click()
      review!.click()
    })
    expect(onRewrite).toHaveBeenCalledOnce()
    expect(onReviewAll).toHaveBeenCalledOnce()
  })
})

const issueBody = {
  kind: 'issue' as const,
  props: {
    issue: {
      id: '1',
      category: 'correctness' as const,
      original: 'teh',
      replacements: ['the'],
      reason: 'Spelling'
    },
    onAccept: () => undefined,
    onIgnore: () => undefined,
    onDismiss: () => undefined,
    onWrong: () => undefined
  }
}

async function renderCard(anchor?: { x: number; y: number }) {
  const host = document.body.appendChild(document.createElement('div'))
  await act(async () => {
    createRoot(host).render(
      <ScribeRoot injectStyles={false}>
        <CardBody body={issueBody} {...(anchor ? { anchor } : {})} />
      </ScribeRoot>
    )
  })
  // The ui-library sets the origin in a microtask, once the host has placed the card.
  await act(async () => {
    await Promise.resolve()
  })
  return host.querySelector<HTMLElement>('[role="dialog"], .ogs-card')!
}

describe('the card grows from its word', () => {
  it("puts the card's transform origin on the anchor", async () => {
    const card = await renderCard({ x: 120, y: 48 })
    // jsdom places everything at 0,0, so the origin is the anchor itself.
    expect(card.style.transformOrigin).toBe('120px 48px')
  })

  it('leaves the origin alone without an anchor', async () => {
    const card = await renderCard()
    expect(card.style.transformOrigin).toBe('')
  })
})
