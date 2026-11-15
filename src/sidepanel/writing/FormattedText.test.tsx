// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { FormattedText } from './FormattedText'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

afterEach(() => {
  document.body.innerHTML = ''
})

async function render(markdown: string) {
  const host = document.body.appendChild(document.createElement('div'))
  await act(async () => {
    createRoot(host).render(<FormattedText markdown={markdown} label="Text in the page" />)
  })
  return host.querySelector('section[aria-label="Text in the page"]')!
}

describe('FormattedText', () => {
  it('shows the field with its structure: paragraphs, bullets, italics, bold, links', async () => {
    const view = await render(
      'Plan:\n- *Scope:* the fix\n- **Owner:** [Sam](https://example.com)\n\n1. one\n2. two'
    )
    expect(view.querySelectorAll('ul > li')).toHaveLength(2)
    expect(view.querySelectorAll('ol > li')).toHaveLength(2)
    expect(view.querySelector('li em')?.textContent).toBe('Scope:')
    expect(view.querySelector('li strong')?.textContent).toBe('Owner:')
    expect(view.querySelector('a')?.getAttribute('href')).toBe('https://example.com')
    expect(view.querySelector('p')?.textContent).toBe('Plan:')
  })

  it('never turns text into markup', async () => {
    const view = await render('<img src=x onerror=alert(1)> [x](javascript:alert(1))')
    expect(view.querySelector('img')).toBeNull()
    expect(view.querySelector('a')).toBeNull()
    expect(view.textContent).toContain('<img src=x onerror=alert(1)>')
  })
})
