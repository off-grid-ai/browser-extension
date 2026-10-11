import { describe, expect, it } from 'vitest'
import { frameLabel, MAX_FRAME_CHARS, parseTaskFrame, parseTaskView, taskTitle } from './task-view'

const view = (status: string) => ({ goal: 'find boots', status, action: '', steps: [] })

describe('taskTitle', () => {
  it('shows Computer Use when that is the tool Desktop actually called', () => {
    expect(taskTitle(parseTaskView(view('running'))!, 'computer_use')).toBe(
      'Using Computer Use: find boots'
    )
    expect(taskTitle(parseTaskView(view('failed'))!, 'computer_use')).toBe('Computer Use')
  })
  it("reads as OGAM's row: 'Using Web Use: goal' while it runs, 'Web Use' after", () => {
    expect(taskTitle(parseTaskView(view('running'))!)).toBe('Using Web Use: find boots')
    for (const s of ['done', 'failed', 'stopped', 'waiting']) {
      expect(taskTitle(parseTaskView(view(s))!)).toBe('Web Use')
    }
  })
})

describe('parseTaskView', () => {
  it('bounds what it keeps, and refuses an unknown status', () => {
    const t = parseTaskView({
      goal: 'g'.repeat(1000),
      status: 'running',
      steps: [...Array.from({ length: 40 }, (_, i) => `s${i}`), 7]
    })
    expect(t?.goal).toHaveLength(300)
    expect(t?.steps).toHaveLength(30)
    expect(t?.steps.at(-1)).toBe('s39')
    expect(t?.action).toBe('')
    expect(parseTaskView({ status: 'paused' })).toBeNull()
    expect(parseTaskView(null)).toBeNull()
  })
})

describe('parseTaskFrame', () => {
  const image = 'data:image/jpeg;base64,/9j/2Q=='
  it('keeps a JPEG capture, its label, and where it acted when that is on the screen', () => {
    expect(parseTaskFrame({ image, label: 'Clicked Go', at: { x: 0.25, y: 1 } })).toEqual({
      image,
      label: 'Clicked Go',
      at: { x: 0.25, y: 1 }
    })
    expect(parseTaskFrame({ image, label: 'x', at: { x: 2, y: 0 } })).toEqual({ image, label: 'x' })
  })
  it('refuses anything but a bounded JPEG data URI', () => {
    expect(parseTaskFrame({ image: 'data:image/png;base64,AA==' })).toBeNull()
    expect(parseTaskFrame({ image: 'https://x.test/a.jpg' })).toBeNull()
    expect(
      parseTaskFrame({ image: `data:image/jpeg;base64,${'A'.repeat(MAX_FRAME_CHARS)}` })
    ).toBeNull()
    expect(parseTaskFrame(null)).toBeNull()
  })
})

describe('frameLabel', () => {
  it("says what the desktop's step did, as a person would", () => {
    expect(frameLabel('browser_navigate', { url: 'https://x.com/search?q=a' })).toBe('Opened x.com')
    expect(frameLabel('browser_navigate', { url: 'nope' })).toBe('Opened a page')
    expect(frameLabel('browser_click', { element: 'Search button', ref: 'e3' })).toBe(
      'Clicked Search button'
    )
    expect(frameLabel('browser_type', { element: 'Search box', text: 'boots' })).toBe(
      'Typed "boots" into Search box'
    )
    expect(frameLabel('browser_select_option', { element: 'Size', values: ['M'] })).toBe(
      'Chose M in Size'
    )
    expect(frameLabel('browser_press_key', { key: 'Enter' })).toBe('Pressed Enter')
    expect(frameLabel('browser_hover', {})).toBe('Pointed at the page')
    expect(frameLabel('browser_snapshot', {})).toBe('Read the page')
    expect(frameLabel('browser_drag', {})).toBe('Worked on the page')
  })
})
