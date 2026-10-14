// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { rpc } from '../rpc'
import { VaultTransfer } from './VaultTransfer'

// Worker messaging and the extension close action are browser boundaries.
vi.mock('../rpc', () => ({ rpc: vi.fn() }))
vi.mock('../closePanel', () => ({ closePanel: vi.fn() }))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root.render(<VaultTransfer onBack={() => undefined} />))
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

async function chooseCsv(size: number, text = 'synthetic csv') {
  const input = host.querySelector<HTMLInputElement>('input[aria-label="LastPass CSV"]')!
  const file = new File([text], 'synthetic.csv', { type: 'text/csv' })
  Object.defineProperty(file, 'size', { value: size })
  Object.defineProperty(file, 'text', { value: () => Promise.resolve(text) })
  Object.defineProperty(input, 'files', { configurable: true, value: [file] })
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

describe('VaultTransfer', () => {
  it('shows the Desktop export instruction with no export control or request', () => {
    expect(host.textContent).toContain(
      'Export your vault from Off Grid AI Desktop. It saves an encrypted KDBX file.'
    )
    expect([...host.querySelectorAll('button')].map((button) => button.textContent)).not.toEqual(
      expect.arrayContaining([expect.stringMatching(/export/i)])
    )
    expect(host.querySelector('a[download]')).toBeNull()
    expect(rpc).not.toHaveBeenCalled()
  })

  it('keeps the CSV picker and sends import data to Desktop', async () => {
    const input = host.querySelector<HTMLInputElement>('input[aria-label="LastPass CSV"]')!
    expect(input.type).toBe('file')
    expect(input.accept).toBe('.csv,text/csv')
    vi.mocked(rpc).mockResolvedValue({
      id: 'a',
      type: 'imported',
      saved: 2,
      skipped: 1,
      failed: 0,
      skippedRows: [{ row: 42, reason: 'duplicate' }],
      skipReasons: { duplicate: 1 }
    })
    await chooseCsv(500_000)
    expect(rpc).toHaveBeenCalledExactlyOnceWith({
      type: 'vault',
      request: { id: expect.any(String), type: 'importCsv', text: 'synthetic csv' }
    })
    await vi.waitFor(() =>
      expect(host.querySelector('[role="status"]')?.textContent).toBe(
        'Imported 2 items. Skipped 1: 1 already in your vault.'
      )
    )
  })

  it('shows a singular imported count when no rows were skipped', async () => {
    vi.mocked(rpc).mockResolvedValue({ id: 'a', type: 'imported', saved: 1, skipped: 0, failed: 0 })
    await chooseCsv(20)
    await vi.waitFor(() =>
      expect(host.querySelector('[role="status"]')?.textContent).toBe('Imported 1 item.')
    )
  })

  it('keeps the import size limit without sending oversized data', async () => {
    await chooseCsv(500_001)
    expect(rpc).not.toHaveBeenCalled()
    await vi.waitFor(() =>
      expect(host.querySelector('[role="status"]')?.textContent).toBe(
        'Choose a CSV smaller than 500 KB.'
      )
    )
  })

  it('keeps the Desktop import error message', async () => {
    vi.mocked(rpc).mockResolvedValue({
      id: 'a',
      type: 'error',
      message: 'The CSV could not be read.'
    })
    await chooseCsv(20)
    await vi.waitFor(() =>
      expect(host.querySelector('[role="status"]')?.textContent).toBe('The CSV could not be read.')
    )
  })
})
