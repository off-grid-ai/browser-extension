// @vitest-environment jsdom
// Every panel surface that loads data shows a loading state and marks its container busy while
// it waits, and drops both once the data lands. Each case holds the boundary's answer open, then
// lets it through.
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Envelope, Request } from '@shared/messaging/contracts'
import { DesktopSection } from './DesktopSection'
import { TextSettings } from './TextSettings'
import { DesktopVoiceSettings } from './MediaSettings'
import { SessionPlayback } from './task-card/SessionPlayback'
import { VaultSecurity } from './vault/VaultSecurity'

const boundary = vi.hoisted(() => ({
  reads: new Map<string, (reply: unknown) => void>(),
  vault: [] as Array<(reply: unknown) => void>
}))
vi.mock('webextension-polyfill', () => ({
  default: {
    runtime: {
      sendMessage: ({ payload }: Envelope<Request>) => {
        if (payload.type === 'desktop.settings.get') {
          return new Promise((resolve) => boundary.reads.set(payload.section, resolve))
        }
        return new Promise(() => undefined)
      }
    }
  }
}))
vi.mock('./closePanel', () => ({ closePanel: vi.fn() }))
vi.mock('./vault/useVault', () => ({
  vaultCall: () => new Promise((resolve) => boundary.vault.push(resolve))
}))
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)

let root: Root
let host: HTMLDivElement
beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  boundary.reads.clear()
  boundary.vault.splice(0)
})

async function render(node: ReactNode) {
  await act(async () => root.render(node))
}
const busy = () => host.querySelector('[aria-busy="true"]')
const bones = () => host.querySelectorAll('[data-slot="skeleton"]').length
/** The placeholders sit inside the busy container, so the whole region reads as loading. */
const busyBones = () => busy()?.querySelectorAll('[data-slot="skeleton"]').length ?? 0

describe('DesktopSection', () => {
  const section = (value: { on: boolean } | undefined) => (
    <DesktopSection value={value} error={null} what="task settings">
      {() => <p>Rows</p>}
    </DesktopSection>
  )
  it('is busy with placeholder rows while the desktop is read', async () => {
    await render(section(undefined))
    expect(busy()?.textContent).toContain('Reading Off Grid AI Desktop')
    expect(busyBones()).toBeGreaterThan(0)
  })
  it('drops them once the value lands', async () => {
    await render(section({ on: true }))
    expect(busy()).toBeNull()
    expect(bones()).toBe(0)
    expect(host.textContent).toContain('Rows')
  })
})

describe('Text settings', () => {
  it('is busy while the desktop is read, then shows the settings', async () => {
    await render(<TextSettings />)
    expect(busy()?.textContent).toContain('Loading settings')
    expect(busyBones()).toBeGreaterThan(0)
    await act(async () => boundary.reads.get('text')!({ payload: { systemPrompt: '' } }))
    expect(busy()).toBeNull()
    expect(bones()).toBe(0)
  })
})

describe('Voice settings', () => {
  const voice = { ttsEnabled: true, voice: 'demo', speed: 1 }
  it('holds a loading place for the voice list until the voices land', async () => {
    await render(<DesktopVoiceSettings voices={null} />)
    await act(async () => boundary.reads.get('voice')!({ payload: voice }))
    const loading = host.querySelector('[aria-label="Loading voices"]')
    expect(loading?.getAttribute('aria-busy')).toBe('true')
    await render(<DesktopVoiceSettings voices={['demo', 'other']} />)
    expect(host.querySelector('[aria-label="Loading voices"]')).toBeNull()
    expect(busy()).toBeNull()
    expect(host.textContent).toContain('Desktop voice')
  })
  it('shows no voice row when the desktop has none', async () => {
    await render(<DesktopVoiceSettings voices={[]} />)
    await act(async () => boundary.reads.get('voice')!({ payload: voice }))
    expect(busy()).toBeNull()
    expect(host.textContent).not.toContain('Desktop voice')
  })
})

describe('Task screen playback', () => {
  it('is busy with a placeholder while the first screen is on its way', async () => {
    await render(<SessionPlayback frames={[]} live />)
    expect(busy()?.textContent).toContain('Getting the first screen')
    expect(busyBones()).toBeGreaterThan(0)
  })
  it('drops it once a screen lands', async () => {
    await render(
      <SessionPlayback frames={[{ image: 'data:image/jpeg;base64,', label: 'Step 1' }]} live />
    )
    expect(busy()).toBeNull()
    expect(host.textContent).not.toContain('Getting the first screen')
  })
})

describe('Vault security check', () => {
  it('is busy while the check runs, and drops it when the answer lands', async () => {
    await render(<VaultSecurity onBack={() => undefined} onOpen={() => undefined} />)
    expect(busy()?.textContent).toContain('Checking')
    expect(busyBones()).toBeGreaterThan(0)
    await act(async () => boundary.vault.forEach((answer) => answer(null)))
    expect(busy()).toBeNull()
    expect(bones()).toBe(0)
    expect(host.textContent).toContain('The security check is not available right now.')
  })
})
