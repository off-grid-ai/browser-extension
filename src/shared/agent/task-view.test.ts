import { describe, expect, it } from 'vitest'
import {
  cdpFrameLabel,
  frameLabel,
  MAX_FRAME_CHARS,
  parseTaskFrame,
  parseTaskView,
  planRows,
  playbackBack,
  playbackForward,
  playbackView,
  taskRowControls,
  taskRowStatus,
  taskTabShowDue,
  taskTabReleaseDue,
  TASK_TAB_SHOW_MS,
  taskTitle
} from './task-view'

const view = (status: string) => ({ goal: 'find boots', status, action: '', steps: [] })

describe('taskTitle', () => {
  it('shows Computer Use when that is the tool Desktop actually called', () => {
    expect(taskTitle(parseTaskView(view('running'))!, 'computer_use')).toBe(
      'Using Computer Use: find boots'
    )
    expect(taskTitle(parseTaskView(view('failed'))!, 'computer_use')).toBe('Computer Use')
  })
  it("reads as OGAM's row: 'Using Web Use: goal' while it runs, 'Web Use' after", () => {
    // Waiting for the user or paused is still the task in hand, not a finished one.
    for (const s of ['running', 'waiting', 'paused']) {
      expect(taskTitle(parseTaskView(view(s))!)).toBe('Using Web Use: find boots')
    }
    for (const s of ['done', 'failed', 'stopped']) {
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
    expect(parseTaskView({ status: 'queued' })).toBeNull()
    expect(parseTaskView(null)).toBeNull()
  })
  it("keeps Desktop's controls and labels, and drops anything it does not accept", () => {
    const t = parseTaskView({
      ...view('waiting'),
      controls: [
        { intent: 'resume', label: 'Continue' },
        { intent: 'stop', label: 'Stop' },
        { intent: 'stop', label: 'Stop twice' },
        { intent: 'delete', label: 'Delete' },
        { intent: 'pause', label: '   ' },
        { intent: 'takeover', label: 'x'.repeat(100) },
        null
      ]
    })
    expect(t?.controls).toEqual([
      { intent: 'resume', label: 'Continue' },
      { intent: 'stop', label: 'Stop' }
    ])
    expect(
      parseTaskView({
        ...view('running'),
        controls: [{ intent: 'takeover', label: 'x'.repeat(100) }]
      })?.controls?.[0]?.label
    ).toHaveLength(40)
    // An older Desktop sends none; the row falls back to its own Stop.
    expect(parseTaskView(view('running'))).not.toHaveProperty('controls')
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

describe('the live task row', () => {
  const task = (status: string, extra: Record<string, unknown> = {}) =>
    parseTaskView({ ...view(status), ...extra })!

  it("shows Desktop's controls while the task is in hand, and none once it settles", () => {
    const controls = [
      { intent: 'resume', label: 'Continue' },
      { intent: 'stop', label: 'Stop' }
    ]
    expect(taskRowControls(task('waiting', { controls }))).toEqual(controls)
    expect(taskRowControls(task('done', { controls }))).toEqual([])
  })

  it('keeps Stop for a running task from a Desktop that sends no controls', () => {
    expect(taskRowControls(task('running'))).toEqual([{ intent: 'stop', label: 'Stop' }])
    expect(taskRowControls(task('waiting'))).toEqual([])
  })

  it('says what the task needs from the user instead of hiding it', () => {
    // Found on a real signup page: the task waited on a password and a CAPTCHA while the
    // panel showed nothing at all.
    expect(taskRowStatus(task('waiting', { action: 'Enter a new password.' }))).toBe(
      'Needs you: Enter a new password.'
    )
    expect(taskRowStatus(task('waiting'))).toBe(
      'Needs you: finish this step in the tab, then press Continue.'
    )
    expect(taskRowStatus(task('paused', { action: 'Paused by you' }))).toBe('Paused: Paused by you')
    expect(taskRowStatus(task('paused'))).toBe('Paused.')
    expect(taskRowStatus(task('running', { action: 'Clicking Next' }))).toBe('Clicking Next')
    expect(taskRowStatus(task('running'))).toBe('Starting.')
  })
})

describe('taskTabShowDue', () => {
  it('shows the banner again while the task is in hand, at most every interval', () => {
    // Found on a real run: the banner cleared after a minute while a local model was still
    // deciding, and while the task waited on the user, so the tab looked abandoned.
    for (const status of ['running', 'waiting', 'paused'] as const) {
      expect(taskTabShowDue(status, 0, TASK_TAB_SHOW_MS)).toBe(true)
      expect(taskTabShowDue(status, 1000, 1000 + TASK_TAB_SHOW_MS - 1)).toBe(false)
    }
  })

  it('never once the task has settled', () => {
    for (const status of ['done', 'failed', 'stopped'] as const) {
      expect(taskTabShowDue(status, 0, 10 * TASK_TAB_SHOW_MS)).toBe(false)
    }
  })
})

describe('the task card, as mobile shows it', () => {
  it("keeps Desktop's status wording and plan, and bounds them", () => {
    const t = parseTaskView({
      ...view('waiting'),
      statusLabel: 'Waiting for you',
      plan: ['Open the sign-up form', 'Fill the details', 'Create the account', 7],
      phase: 1
    })
    expect(t?.statusLabel).toBe('Waiting for you')
    expect(t?.plan).toEqual(['Open the sign-up form', 'Fill the details', 'Create the account'])
    expect(planRows(t!).map((r) => r.state)).toEqual(['done', 'now', 'next'])
    expect(parseTaskView({ ...view('running'), plan: ['a'], phase: 'x' })?.phase).toBe(-1)
    expect(parseTaskView(view('running'))).not.toHaveProperty('plan')
  })

  it('marks every phase done once the task is done, and none in hand once it failed', () => {
    const plan = { plan: ['a', 'b'], phase: 1 }
    expect(planRows(parseTaskView({ ...view('done'), ...plan })!).map((r) => r.state)).toEqual([
      'done',
      'done'
    ])
    expect(planRows(parseTaskView({ ...view('failed'), ...plan })!).map((r) => r.state)).toEqual([
      'done',
      'next'
    ])
  })

  it('steps back from the live screen through the saved ones, and forward to live again', () => {
    // Found live: the panel showed only the newest screen, with no way back to earlier ones.
    let place = { reviewing: false, index: 0 }
    expect(playbackView(place, 3, true)).toEqual({
      selected: null,
      label: 'Live',
      canBack: true,
      canForward: false
    })
    place = playbackBack(place, 3, true)
    expect(playbackView(place, 3, true).label).toBe('Step 3 of 3')
    place = playbackBack(place, 3, true)
    place = playbackBack(place, 3, true)
    place = playbackBack(place, 3, true)
    expect(playbackView(place, 3, true)).toMatchObject({ label: 'Step 1 of 3', canBack: false })
    place = playbackForward(playbackForward(place, 3, true), 3, true)
    expect(playbackView(place, 3, true).label).toBe('Step 3 of 3')
    place = playbackForward(place, 3, true)
    expect(playbackView(place, 3, true)).toMatchObject({ label: 'Live', canForward: false })
  })

  it('replays the saved screens once the task has settled', () => {
    let place = { reviewing: false, index: 2 }
    expect(playbackView(place, 3, false)).toMatchObject({ label: 'Step 3 of 3', canForward: false })
    place = playbackBack(place, 3, false)
    expect(playbackView(place, 3, false)).toMatchObject({
      label: 'Step 2 of 3',
      canBack: true,
      canForward: true
    })
    expect(playbackView({ reviewing: false, index: 0 }, 0, false)).toMatchObject({
      selected: null,
      canBack: false
    })
  })
})

describe('cdpFrameLabel', () => {
  it('names the debugger commands that act on the page, once per action', () => {
    // Found live: with the debugger attached the live view never got a screen.
    expect(cdpFrameLabel('Input.dispatchMouseEvent', { type: 'mousePressed' })).toBeNull()
    expect(cdpFrameLabel('Input.dispatchMouseEvent', { type: 'mouseReleased' })).toBe('Clicked')
    expect(cdpFrameLabel('Input.insertText', { text: 'secret' })).toBe('Typed')
    expect(cdpFrameLabel('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter' })).toBe(
      'Pressed Enter'
    )
    // A typed character is part of Typed, not a step of its own.
    expect(cdpFrameLabel('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a' })).toBeNull()
    expect(cdpFrameLabel('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter' })).toBeNull()
    expect(cdpFrameLabel('Page.navigate', { url: 'https://x.test' })).toBe('Opened a page')
    expect(cdpFrameLabel('Runtime.evaluate', {})).toBeNull()
    expect(cdpFrameLabel('Input.dispatchMouseEvent', undefined)).toBeNull()
  })

  it('never puts what was typed in the label', () => {
    expect(cdpFrameLabel('Input.insertText', { text: 'hunter2' })).not.toContain('hunter2')
  })
})

it.each([
  ['running', false],
  ['waiting', false],
  ['paused', false],
  ['done', true],
  ['failed', true],
  ['stopped', true]
] as const)('releases the task tab for %s: %s', (status, release) => {
  expect(taskTabReleaseDue(status)).toBe(release)
})
