// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TextSettings } from './TextSettings'
import { TasksSettings } from './TasksSettings'
import { RemoteSettings } from './RemoteSettings'
import { TaskLineups } from './TaskLineups'
import { createStubSettings } from '../../integration-tests/fixtures/desktop/stub-settings'
import type { TextSettings as Text, TasksSettings as Tasks } from '@shared/bridge/settings'
import { UPDATE_DESKTOP } from '@shared/desktop/settings-options'
import { panelBrowser } from '../../integration-tests/fixtures/browser/panel-browser'

// The browser is the boundary: the settings screens' real rpc asks the worker through it
// (panelBrowser.worker.answer plays the worker's replies), and the real BrowserTasksRow asks it
// for site access.
vi.mock('webextension-polyfill', async () => ({
  default: (await import('../../integration-tests/fixtures/browser/panel-browser')).panelBrowser
    .browser
}))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let root: Root
let host: HTMLDivElement
beforeEach(() => {
  panelBrowser.reset()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})
async function render(element: React.ReactNode) {
  await act(async () => root.render(element))
}
function select(label: string) {
  return host.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!
}
async function choose(label: string, value: string) {
  await act(async () => {
    const control = select(label)
    control.value = value
    control.dispatchEvent(new Event('change', { bubbles: true }))
  })
}
const text: Text = {
  ctxSize: 16384,
  maxTokens: 8192,
  reasoningBudget: 777,
  speculativeDecoding: 'off',
  draftModel: 'saved.gguf',
  options: {
    thinkingBudgets: [0, 777],
    speculativeModes: [
      { value: 'off', label: 'Desktop off', disabled: false },
      { value: 'mtp', label: 'Desktop MTP unavailable', disabled: true },
      { value: 'draft', label: 'Desktop draft', disabled: false },
      { value: 'dflash', label: 'Desktop DFlash', disabled: false }
    ],
    draftModels: [{ id: 'desktop.gguf', label: 'Desktop draft model' }],
    dflashModels: [{ id: 'flash.gguf', label: 'Desktop flash model' }]
  }
}

describe('Text choices and corrected saves over the bridge', () => {
  it('shows only Desktop budgets, mode labels and disabled flags', async () => {
    panelBrowser.worker.answer = () => text
    await render(<TextSettings />)
    expect([...select('Thinking budget').options].map((option) => option.value)).toEqual([
      '0',
      '777'
    ])
    expect([...select('Speculative decoding').options].map((option) => option.textContent)).toEqual(
      ['Desktop off', 'Desktop MTP unavailable', 'Desktop draft', 'Desktop DFlash']
    )
    expect(select('Speculative decoding').options[1]?.disabled).toBe(true)
  })
  it('sends only the chosen mode and displays Desktop corrected mode, budget and draft', async () => {
    panelBrowser.worker.answer = (request) =>
      request.type === 'desktop.settings.set'
        ? {
            ok: true,
            value: {
              ...text,
              speculativeDecoding: 'dflash',
              draftModel: 'flash.gguf',
              reasoningBudget: 0
            }
          }
        : text
    await render(<TextSettings />)
    await choose('Speculative decoding', 'draft')
    expect(panelBrowser.worker.requests().at(-1)).toEqual({
      type: 'desktop.settings.set',
      section: 'text',
      patch: { speculativeDecoding: 'draft' }
    })
    expect(select('Speculative decoding').value).toBe('dflash')
    expect(select('Thinking budget').value).toBe('0')
    expect(select('Draft model').value).toBe('flash.gguf')
    expect([...select('Draft model').options].map((option) => option.textContent)).toEqual([
      'Desktop flash model'
    ])
  })
  it('uses Desktop draft choices and accepts the corrected saved draft', async () => {
    const draft = { ...text, speculativeDecoding: 'draft' }
    panelBrowser.worker.answer = (request) =>
      request.type === 'desktop.settings.set'
        ? { ok: true, value: { ...draft, draftModel: 'desktop.gguf' } }
        : draft
    await render(<TextSettings />)
    expect(select('Draft model').options[0]?.textContent).toBe('Desktop draft model')
    await choose('Draft model', 'desktop.gguf')
    expect(panelBrowser.worker.requests().at(-1)).toEqual({
      type: 'desktop.settings.set',
      section: 'text',
      patch: { draftModel: 'desktop.gguf' }
    })
    expect(select('Draft model').value).toBe('desktop.gguf')
  })
  it('does not lower a budget when Max output changes; Desktop corrects it', async () => {
    panelBrowser.worker.answer = (request) =>
      request.type === 'desktop.settings.set'
        ? { ok: true, value: { ...text, maxTokens: 128, reasoningBudget: 0 } }
        : text
    await render(<TextSettings />)
    const input = host.querySelector<HTMLInputElement>('[aria-label="Max output"]')!
    await act(async () => {
      input.value = '128'
      input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    })
    expect(panelBrowser.worker.requests().at(-1)).toEqual({
      type: 'desktop.settings.set',
      section: 'text',
      patch: { maxTokens: 128 }
    })
    expect(select('Thinking budget').value).toBe('0')
    expect(host.querySelector<HTMLInputElement>('[aria-label="Max output"]')?.value).toBe('128')
  })
  it('disables old-Desktop choices and shows only their current values', async () => {
    panelBrowser.worker.answer = () => ({
      reasoningBudget: 123,
      speculativeDecoding: 'draft',
      draftModel: 'old.gguf'
    })
    await render(<TextSettings />)
    for (const [label, value] of [
      ['Thinking budget', '123'],
      ['Speculative decoding', 'draft'],
      ['Draft model', 'old.gguf']
    ]) {
      const control = select(label!)
      expect(control.disabled).toBe(true)
      expect(control.options).toHaveLength(1)
      expect(control.value).toBe(value)
      expect(control.title).toBe(UPDATE_DESKTOP)
    }
  })
  it('shows save refusal and the last saved settings', async () => {
    panelBrowser.worker.answer = (request) =>
      request.type === 'desktop.settings.set'
        ? { ok: false, error: 'Desktop refused this choice.' }
        : text
    await render(<TextSettings />)
    await choose('Thinking budget', '0')
    expect(host.textContent).toContain('Desktop refused this choice.')
    expect(select('Thinking budget').value).toBe('777')
  })
  it('asks for pairing when Desktop returns no section', async () => {
    panelBrowser.worker.answer = () => null
    await render(<TextSettings />)
    expect(host.textContent).toContain('Pair with Off Grid AI Desktop')
  })
})

describe('Task choices and role availability', () => {
  it('shows Desktop options, role lists and disabled strategy reason', async () => {
    const tasks = createStubSettings().read('tasks')
    const value: Tasks = {
      ...tasks,
      options: {
        contexts: ['32k'],
        screenshotSizes: ['compact'],
        visualHistory: [5],
        checkpoints: [10],
        rails: ['ax'],
        browserTargets: ['default_browser']
      },
      strategies: [
        {
          value: 'same_as_chat',
          available: false,
          reasonIfNot: 'No active text model.',
          decision: [],
          grounding: [],
          reasoner: []
        },
        {
          value: 'decision_plus_reasoning',
          available: true,
          decision: [{ id: 'desktop-choice', label: 'Desktop decision' }],
          grounding: [],
          reasoner: []
        }
      ],
      web: {
        ...tasks.web,
        modelStrategy: 'decision_plus_reasoning',
        decisionModelId: 'desktop-choice'
      }
    }
    panelBrowser.worker.answer = () => value
    await render(<TasksSettings />)
    expect(select('Web Use model strategy').options[0]?.disabled).toBe(true)
    expect(select('Web Use model strategy').options[0]?.title).toBe('No active text model.')
    for (const [label, option] of [
      ['task context', '32k'],
      ['screenshot size', 'compact'],
      ['visual history', '5'],
      ['recovery checkpoint', '10']
    ]) {
      expect([...select(`Web Use ${label}`).options].map((entry) => entry.value)).toEqual([option])
    }
    expect(select('Web Use decision model').options[0]?.textContent).toBe('Desktop decision')
    expect(select('Web Use browser').options).toHaveLength(1)
    expect(host.querySelector('[aria-label="ax rail"]')).not.toBeNull()
    expect(host.querySelector('[aria-label="vision rail"]')).toBeNull()
  })
  it('disables older Desktop task choices and rails', async () => {
    const {
      options: _options,
      strategies: _strategies,
      ...value
    } = createStubSettings().read('tasks')
    panelBrowser.worker.answer = () => value
    await render(<TasksSettings />)
    for (const control of host.querySelectorAll('select')) {
      expect(control.disabled).toBe(true)
      expect(control.options).toHaveLength(1)
      expect(control.title).toBe(UPDATE_DESKTOP)
    }
    expect(host.querySelector<HTMLButtonElement>('[aria-label="vision rail"]')?.disabled).toBe(true)
  })
  it('uses Desktop role choices instead of model tags', async () => {
    const tasks = createStubSettings().read('tasks')
    const onChoose = vi.fn()
    await render(
      <TaskLineups
        settings={tasks}
        busy={false}
        onChoose={onChoose}
        view={{
          badges: {},
          tasks: [
            {
              task: 'computer_use',
              taskLabel: 'Computer Use',
              strategyLabel: 'Desktop strategy',
              slots: [
                {
                  role: 'grounding_specialist',
                  label: 'Specialist',
                  does: 'Desktop description',
                  modelId: 'demo-grounder',
                  modelName: 'Current',
                  remote: false
                }
              ]
            }
          ]
        }}
      />
    )
    expect(select('Computer Use Specialist').options[0]?.textContent).toBe('UI-TARS 7B (demo)')
    await choose('Computer Use Specialist', 'demo-grounder')
    expect(onChoose).toHaveBeenCalled()
    await render(
      <TaskLineups
        settings={undefined}
        busy={false}
        onChoose={onChoose}
        view={{
          badges: {},
          tasks: [
            {
              task: 'web_use',
              taskLabel: 'Web Use',
              strategyLabel: 'Old',
              slots: [
                {
                  role: 'decision',
                  label: 'Decision',
                  does: 'Decides',
                  modelId: 'saved',
                  modelName: 'Saved',
                  remote: true
                }
              ]
            }
          ]
        }}
      />
    )
    expect(select('Web Use Decision').disabled).toBe(true)
    expect(select('Web Use Decision').title).toBe(UPDATE_DESKTOP)
  })
})

describe('Remote server availability', () => {
  it('uses Desktop flags and reasons regardless of the model name', async () => {
    panelBrowser.worker.answer = () => ({
      active: false,
      activeServerId: null,
      servers: [
        {
          id: 'blocked',
          name: 'Blocked',
          host: 'blocked.test',
          model: 'Model exists',
          available: false,
          reasonIfNot: 'Server is offline.'
        },
        { id: 'old', name: 'Old Desktop', host: 'old.test', model: 'Old model' },
        { id: 'allowed', name: 'Allowed', host: 'allowed.test', model: '', available: true }
      ]
    })
    await render(<RemoteSettings />)
    const buttons = [...host.querySelectorAll('li button')] as HTMLButtonElement[]
    expect(buttons.map((button) => button.disabled)).toEqual([true, true, false])
    expect(buttons[0]?.title).toBe('Server is offline.')
    expect(buttons[1]?.title).toBe(UPDATE_DESKTOP)
    await act(async () =>
      host.querySelector<HTMLButtonElement>('[aria-label="Use remote server"]')!.click()
    )
    expect(panelBrowser.worker.requests().at(-1)).toEqual({
      type: 'desktop.settings.set',
      section: 'remote',
      patch: { use: 'allowed' }
    })
  })
})
