// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Envelope, Request } from '@shared/messaging/contracts'
import { TextSettings } from './TextSettings'

const boundary = vi.hoisted(() => ({
  reads: [] as Array<(reply: unknown) => void>,
  writes: [] as Request[]
}))
vi.mock('webextension-polyfill', () => ({
  default: {
    runtime: {
      sendMessage: ({ payload }: Envelope<Request>) => {
        if (payload.type === 'desktop.settings.get' && payload.section === 'text') {
          return new Promise((resolve) => boundary.reads.push(resolve))
        }
        // A desktop with nothing changed holds the settings watch open.
        if (payload.type === 'desktop.settings.watch') {
          return new Promise(() => undefined)
        }
        boundary.writes.push(payload)
        return Promise.resolve({ payload: { ok: false } })
      }
    }
  }
}))
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)

let root: ReturnType<typeof createRoot>
let host: HTMLDivElement
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  boundary.reads.splice(0)
  boundary.writes.splice(0)
})

async function mount(systemPrompt: string | undefined) {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root.render(<TextSettings />))
  await act(async () => boundary.reads.shift()!({ payload: { systemPrompt } }))
}

describe('Desktop system prompt in Text settings', () => {
  it('shows the prompt as read-only text and refreshes it from Desktop without a write', async () => {
    await mount('Answer briefly.\nUse plain words.')
    expect(host.textContent).toContain('Answer briefly.\nUse plain words.')
    expect(host.textContent).toContain('Edit the system prompt in Off Grid AI Desktop.')
    expect(host.querySelector('textarea, [contenteditable="true"]')).toBeNull()

    await act(async () => window.dispatchEvent(new Event('focus')))
    await act(async () =>
      boundary.reads.shift()!({ payload: { systemPrompt: 'Answer in French.' } })
    )
    expect(host.textContent).toContain('Answer in French.')
    expect(host.textContent).not.toContain('Answer briefly.')
    expect(boundary.writes).toEqual([])
  })

  it.each(['', undefined])('keeps an empty prompt read-only: %j', async (systemPrompt) => {
    await mount(systemPrompt)
    expect(host.textContent).toContain('Edit the system prompt in Off Grid AI Desktop.')
    expect(host.querySelector('textarea, [contenteditable="true"]')).toBeNull()
    expect(boundary.writes).toEqual([])
  })
})
