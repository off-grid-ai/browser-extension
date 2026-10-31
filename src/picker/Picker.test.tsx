// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PICKER_COPY } from '@shared/inline/picker'
import { Picker } from './Picker'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('Picker close button', () => {
  it('is the library icon button: named, with a tooltip, and it closes the picker', () => {
    const onClose = vi.fn()
    act(() =>
      root.render(<Picker accounts={[]} onClose={onClose} onFill={() => Promise.resolve(null)} />)
    )
    const close = host.querySelector<HTMLButtonElement>(`button[aria-label="${PICKER_COPY.close}"]`)
    expect(close?.type).toBe('button')
    expect(close?.title).toBe(PICKER_COPY.close)
    expect(close?.className).not.toContain('close')
    act(() => close!.click())
    expect(onClose).toHaveBeenCalledOnce()
  })
})
