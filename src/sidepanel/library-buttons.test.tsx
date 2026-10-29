// @vitest-environment jsdom
// The panel's buttons are the library's (./Button, ./IconButton): each one renders with the
// library's data-slot, keeps its wording and behaviour, and an icon-only one carries both an
// accessible name and a tooltip.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { X } from '@phosphor-icons/react'
import { Chip } from './Composer'
import { HistoryRow } from './HistoryRow'
import { MessageActions } from './MessageActions'
import { Activity } from './task-card/TaskDetails'
import { SessionPlayback } from './task-card/SessionPlayback'
import type { Message } from './useChat'

// The device boundary: the extension API. The real vault offer asks the worker over it; the
// worker holds every answer open, so the offer stays hidden and the buttons under test render
// as they ship.
vi.mock('webextension-polyfill', () => ({
  default: { runtime: { sendMessage: () => new Promise(() => undefined) } }
}))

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

const named = (name: string) =>
  host.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)
const byText = (text: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(text))

/** Library Button, a plain button type, and a tooltip that says what the icon does. */
function expectIconAction(button: HTMLButtonElement | null, tooltip: string) {
  expect(button?.dataset.slot).toBe('button')
  expect(button?.type).toBe('button')
  expect(button?.title).toBe(tooltip)
}

describe('MessageActions buttons', () => {
  const versions: Message = {
    role: 'assistant',
    content: 'Hello from the stub',
    variants: [
      { role: 'assistant', content: 'First' },
      { role: 'assistant', content: 'Hello from the stub' }
    ],
    variantIndex: 1
  }

  it('the actions menu button has a tooltip and opens the menu', () => {
    act(() => root.render(<MessageActions message={versions} handlers={{}} />))
    const more = named('Message actions')
    expectIconAction(more, 'Message actions')
    expect(more?.getAttribute('aria-expanded')).toBe('false')
    act(() => more!.click())
    expect(more?.getAttribute('aria-expanded')).toBe('true')
  })

  it('steps between answer versions and stops at the first', () => {
    const onVersion = vi.fn()
    act(() => root.render(<MessageActions message={versions} handlers={{ onVersion }} />))
    expectIconAction(named('Previous answer'), 'Previous answer')
    expectIconAction(named('Next answer'), 'Next answer')
    expect(named('Next answer')?.disabled).toBe(true)
    act(() => named('Previous answer')!.click())
    expect(onVersion).toHaveBeenCalledWith(0)
    act(() => named('Next answer')!.click())
    expect(onVersion).toHaveBeenCalledTimes(1)
  })
})

describe('Composer chip', () => {
  it('removes with a named, tooltipped library button', () => {
    const onRemove = vi.fn()
    act(() => root.render(<Chip label="Agent" icon={<X />} onRemove={onRemove} />))
    expectIconAction(named('Remove Agent'), 'Remove Agent')
    act(() => named('Remove Agent')!.click())
    expect(onRemove).toHaveBeenCalledOnce()
  })
})

describe('HistoryRow buttons', () => {
  it('opens, renames and asks before deleting through library buttons', () => {
    const onOpen = vi.fn()
    act(() =>
      root.render(
        <ul>
          <HistoryRow
            row={{ id: 'c1', title: 'Lisbon trip' }}
            active={false}
            hovered={false}
            onHover={() => undefined}
            delay={0}
            onOpen={onOpen}
            onDelete={() => undefined}
            onRename={() => undefined}
          />
        </ul>
      )
    )
    const open = byText('Lisbon trip')
    expect(open?.dataset.slot).toBe('button')
    act(() => open!.click())
    expect(onOpen).toHaveBeenCalledWith('c1')
    expectIconAction(named('Rename Lisbon trip'), 'Rename')
    expectIconAction(named('Delete Lisbon trip'), 'Delete')
  })
})

describe('Task card buttons', () => {
  it('Activity folds open from a library button', () => {
    act(() => root.render(<Activity steps={['Opened the page', 'Clicked Buy']} />))
    const toggle = byText('Activity')
    expect(toggle?.dataset.slot).toBe('button')
    expect(toggle?.getAttribute('aria-expanded')).toBe('false')
    act(() => toggle!.click())
    expect(toggle?.getAttribute('aria-expanded')).toBe('true')
    expect(host.querySelector('ol')?.textContent).toContain('Clicked Buy')
  })

  it('session replay controls are named, tooltipped library buttons', () => {
    const frames = [
      { image: 'data:image/jpeg;base64,AA', label: 'one' },
      { image: 'data:image/jpeg;base64,BB', label: 'two' }
    ]
    act(() => root.render(<SessionPlayback frames={frames} live={false} />))
    expectIconAction(named('Show previous task step'), 'Show previous task step')
    expectIconAction(named('Show next task step'), 'Show next task step')
    expectIconAction(named('Play'), 'Play')
    expectIconAction(named('Full screen'), 'Full screen')
    act(() => named('Full screen')!.click())
    expectIconAction(named('Close full screen'), 'Close full screen')
    act(() => named('Close full screen')!.click())
    expect(named('Close full screen')).toBeNull()
  })
})
