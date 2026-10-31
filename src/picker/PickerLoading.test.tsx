// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PICKER_COPY } from '@shared/inline/picker'
import { Picker } from './Picker'
import { PickerLoading } from './PickerLoading'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let root: Root
let host: HTMLDivElement
beforeEach(() => {
  // jsdom lays nothing out; the picker scrolls its highlighted row into view.
  Element.prototype.scrollIntoView = () => undefined
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('saved-logins picker loading state', () => {
  it('is busy and says it is loading while the logins are asked for', () => {
    act(() => root.render(<PickerLoading />))
    expect(host.querySelector('.picker')?.getAttribute('aria-busy')).toBe('true')
    expect(host.querySelector('[role="status"]')?.textContent).toBe(PICKER_COPY.loading)
    expect(host.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0)
  })

  it('drops the busy state and the bones once the logins land', () => {
    act(() => root.render(<PickerLoading />))
    const accounts = [{ uuid: 'a', title: 'Example', username: 'demo' }]
    act(() =>
      root.render(
        <Picker accounts={accounts} onFill={async () => null} onClose={() => undefined} />
      )
    )
    expect(host.querySelector('[aria-busy]')).toBeNull()
    expect(host.querySelector('[data-slot="skeleton"]')).toBeNull()
    expect(host.textContent).not.toContain(PICKER_COPY.loading)
    expect(host.querySelectorAll('[role="option"]')).toHaveLength(1)
  })
})
