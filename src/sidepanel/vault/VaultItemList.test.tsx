// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ItemSummary } from '@shared/vault/protocol'
import { VaultItemList } from './VaultItemList'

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

const item: ItemSummary = {
  uuid: 'u1',
  kind: 'login',
  title: 'Example',
  subtitle: 'demo',
  favorite: false
}
function render(listed: boolean, items: readonly ItemSummary[]) {
  act(() =>
    root.render(<VaultItemList listed={listed} items={items} query="" onOpen={() => undefined} />)
  )
  return host.querySelector('ul[aria-label="Vault items"]')!
}

describe('vault item list loading state', () => {
  it('is busy with a loading line, not "Nothing here yet.", until the list lands', () => {
    const list = render(false, [])
    expect(list.getAttribute('aria-busy')).toBe('true')
    expect(list.textContent).toContain('Loading vault items')
    expect(list.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0)
    expect(list.textContent).not.toContain('Nothing here yet.')
  })

  it('drops the busy state and shows the items once they land', () => {
    render(false, [])
    const list = render(true, [item])
    expect(list.hasAttribute('aria-busy')).toBe(false)
    expect(list.textContent).not.toContain('Loading vault items')
    expect(list.querySelector('[data-slot="skeleton"]')).toBeNull()
    expect(list.textContent).toContain('Example')
  })

  it('says "Nothing here yet." only once the desktop answered with no items', () => {
    const list = render(true, [])
    expect(list.hasAttribute('aria-busy')).toBe(false)
    expect(list.textContent).toContain('Nothing here yet.')
  })

  it('offers the next step in an empty vault, and names a search that found nothing', () => {
    let added = 0
    let imported = 0
    const show = (query: string) => {
      act(() =>
        root.render(
          <VaultItemList
            listed
            items={[]}
            query={query}
            onOpen={() => undefined}
            addLabel="Add login"
            onAdd={() => added++}
            onImport={() => imported++}
          />
        )
      )
      return host.querySelector('ul[aria-label="Vault items"]')!
    }
    const empty = show('')
    const buttons = [...empty.querySelectorAll('button')]
    expect(buttons.map((b) => b.textContent)).toEqual(['Add login', 'Import'])
    act(() => buttons.forEach((b) => b.click()))
    expect([added, imported]).toEqual([1, 1])

    const searched = show('zzz')
    expect(searched.textContent).toContain('No items match.')
    expect(searched.querySelectorAll('button')).toHaveLength(0)
  })
})
