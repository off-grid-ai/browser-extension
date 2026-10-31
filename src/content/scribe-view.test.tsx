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
