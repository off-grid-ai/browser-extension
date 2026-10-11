// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseDesktopEvent } from '@shared/messaging/port'
import { MessageActions } from './MessageActions'
import type { Message } from './useChat'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
const done = parseDesktopEvent({
  type: 'done',
  metrics: { model: 'stub-model', promptTokens: 12, completionTokens: 5, tokensPerSecond: 42.5 }
})!
const message: Message = {
  role: 'assistant',
  content: 'Hello from the stub',
  ...(done.type === 'done' ? { metrics: done.metrics } : {})
}

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})
const detailsButton = () =>
  [...host.querySelectorAll('button')].find((button) => button.textContent === 'Generation details')

describe('MessageActions generation details', () => {
  it('hides details by default', () => {
    act(() => root.render(<MessageActions message={message} handlers={{}} />))
    expect(detailsButton()).toBeUndefined()
    expect(host.textContent).not.toContain('42.5 tok/s')
  })

  it('shows all four Pro fields when enabled and expanded', () => {
    act(() => root.render(<MessageActions message={message} handlers={{ details: true }} />))
    expect(detailsButton()?.getAttribute('aria-expanded')).toBe('false')
    expect(host.querySelector('p')).toBeNull()
    act(() => detailsButton()!.click())
    expect(detailsButton()?.getAttribute('aria-expanded')).toBe('true')
    expect(host.querySelector('p')?.textContent).toBe(
      'stub-model · 12 prompt tokens · 5 output tokens · 42.5 tok/s'
    )
    act(() => detailsButton()!.click())
    expect(host.querySelector('p')).toBeNull()
  })

  it('does not offer details for a plain done event', () => {
    const plain: Message = { role: 'assistant', content: message.content }
    act(() => root.render(<MessageActions message={plain} handlers={{ details: true }} />))
    expect(detailsButton()).toBeUndefined()
  })
})
