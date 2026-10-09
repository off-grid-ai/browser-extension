// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PillTabs, TabPanel } from './PillTabs'

// The real component in a real DOM: keys are dispatched as the browser would, and what the
// person gets (focus, selection, the panel's label) is read back from the DOM.

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const TABS = [
  { id: 'text', label: 'Text' },
  { id: 'voice', label: 'Voice' },
  { id: 'image', label: 'Image' },
  { id: 'general', label: 'General' }
] as const
type Tab = (typeof TABS)[number]['id']

function Harness() {
  const [tab, setTab] = useState<Tab>('text')
  return (
    <>
      <button type="button">Before</button>
      <PillTabs label="Settings section" idBase="s" tabs={TABS} value={tab} onChange={setTab} />
      <TabPanel idBase="s" value={tab}>
        <p>{tab} settings</p>
      </TabPanel>
    </>
  )
}

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root.render(<Harness />))
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const tabs = () => [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
const tab = (name: string) => tabs().find((t) => t.textContent === name) as HTMLButtonElement
const selected = () => tabs().find((t) => t.getAttribute('aria-selected') === 'true')
const panel = () => host.querySelector<HTMLElement>('[role="tabpanel"]') as HTMLElement

function press(key: string) {
  const target = document.activeElement as HTMLElement
  let notCancelled = true
  act(() => {
    notCancelled = target.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    )
  })
  return !notCancelled
}

describe('PillTabs keyboard access', () => {
  it('puts only the selected tab in the Tab order', () => {
    expect(tabs().map((t) => t.tabIndex)).toEqual([0, -1, -1, -1])
    act(() => tab('Image').click())
    expect(tabs().map((t) => t.tabIndex)).toEqual([-1, -1, 0, -1])
  })

  it('moves focus and selection with the arrow keys, wrapping at both ends', () => {
    tab('Text').focus()
    expect(press('ArrowRight')).toBe(true)
    expect(document.activeElement).toBe(tab('Voice'))
    expect(selected()).toBe(tab('Voice'))
    expect(panel().textContent).toBe('voice settings')

    press('ArrowLeft')
    press('ArrowLeft')
    expect(document.activeElement).toBe(tab('General'))
    expect(selected()).toBe(tab('General'))

    press('ArrowRight')
    expect(document.activeElement).toBe(tab('Text'))
    expect(selected()).toBe(tab('Text'))
  })

  it('jumps to the first and last tab with Home and End', () => {
    tab('Text').focus()
    press('End')
    expect(document.activeElement).toBe(tab('General'))
    expect(selected()).toBe(tab('General'))
    press('Home')
    expect(document.activeElement).toBe(tab('Text'))
    expect(selected()).toBe(tab('Text'))
  })

  it('leaves other keys alone so Tab still leaves the list', () => {
    tab('Voice').focus()
    expect(press('Tab')).toBe(false)
    expect(press('ArrowDown')).toBe(false)
    expect(selected()).toBe(tab('Text'))
  })

  it('ties every tab to the panel, and labels the panel with the selected tab', () => {
    for (const t of tabs()) {
      expect(t.getAttribute('aria-controls')).toBe(panel().id)
    }
    expect(panel().getAttribute('aria-labelledby')).toBe(tab('Text').id)
    tab('Text').focus()
    press('End')
    expect(panel().getAttribute('aria-labelledby')).toBe(tab('General').id)
    expect(new Set(tabs().map((t) => t.id)).size).toBe(TABS.length)
  })
})
