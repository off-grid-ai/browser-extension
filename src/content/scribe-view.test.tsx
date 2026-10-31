// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { ScribeRoot } from '@offgrid/operator-ui/scribe'
import { CardBody } from './scribe-view'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

afterEach(() => {
  document.body.innerHTML = ''
})

describe('the issue card', () => {
  it('holds its footer actions inside the same surface as the card, not on the page', async () => {
    const host = document.body.appendChild(document.createElement('div'))
    const noop = () => undefined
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
                onWrong: noop
              },
              foot: [
                { label: 'Rewrite', act: noop },
                { label: 'Review all', act: noop }
              ]
            }}
          />
        </ScribeRoot>
      )
    })
    const surface = host.querySelector('.cardbox')
    expect(surface?.querySelector('.ogs-card')).not.toBeNull()
    const rewrite = Array.from(host.querySelectorAll('button')).find(
      (b) => b.textContent === 'Rewrite'
    )
    const review = Array.from(host.querySelectorAll('button')).find(
      (b) => b.textContent === 'Review all'
    )
    expect(rewrite && surface?.contains(rewrite)).toBe(true)
    expect(review && surface?.contains(review)).toBe(true)
  })
})
