// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ModelMenu, type ModelMenuProps } from './ModelMenu'

vi.mock('./closePanel', () => ({ closePanel: vi.fn() }))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let root: Root
let host: HTMLDivElement
beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const base: ModelMenuProps = {
  label: 'demo-model',
  choices: null,
  switching: null,
  onPick: () => undefined,
  onManage: () => undefined
}
function openMenu(props: ModelMenuProps) {
  act(() => root.render(<ModelMenu {...props} />))
  act(() => host.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!.click())
  return host.querySelector('[role="menu"]')!
}

describe('model menu loading state', () => {
  it('is busy with a loading line and placeholder rows until the models land', () => {
    const menu = openMenu(base)
    expect(menu.querySelector('[aria-busy="true"]')).not.toBeNull()
    expect(menu.textContent).toContain('Loading models')
    expect(menu.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0)
  })

  it('drops the busy state once the models land', () => {
    const menu = openMenu({ ...base, choices: { current: null, onDevice: [], remote: [] } })
    expect(menu.querySelector('[aria-busy="true"]')).toBeNull()
    expect(menu.textContent).not.toContain('Loading models')
    expect(menu.querySelector('[data-slot="skeleton"]')).toBeNull()
  })
})
