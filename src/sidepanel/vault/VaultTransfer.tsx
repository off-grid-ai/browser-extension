// Import from LastPass (its CSV export) and export the same format. Parsing and mapping are
// shared/vault/csv.ts; imported items go to the desktop vault, never to browser storage.

import { useState, type ChangeEvent } from 'react'
import { parseLastPassCsv, serializeLastPassCsv, toCreateRequests } from '@shared/vault/csv'
import type { VaultItem } from '@shared/vault/protocol'
import { Screen, SectionLabel } from '../ui'
import { vaultCall } from './useVault'

export function VaultTransfer(props: { readonly onBack: () => void }) {
  const [status, setStatus] = useState<string | null>(null)

  const importFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) {
      return
    }
    const parsed = parseLastPassCsv(await file.text())
    if (parsed.error) {
      setStatus(`That file could not be read (${parsed.error.replace(/_/g, ' ')}).`)
      return
    }
    let saved = 0
    for (const request of toCreateRequests(parsed.items)) {
      const { id: _id, ...rest } = request as { id: string }
      const r = await vaultCall(rest as never)
      saved += r?.type === 'saved' ? 1 : 0
    }
    const skipped = parsed.skipped.length ? `, ${parsed.skipped.length} rows skipped` : ''
    setStatus(
      `Imported ${saved} of ${parsed.items.length} items into Off Grid AI Desktop${skipped}.`
    )
  }

  const exportFile = async () => {
    if (!window.confirm('The export is a plain-text file with every password in it. Continue?')) {
      return
    }
    const list = await vaultCall({ type: 'list' })
    const items: VaultItem[] = []
    for (const entry of list?.type === 'items' ? list.entries : []) {
      const got = await vaultCall({ type: 'get', uuid: entry.uuid })
      if (got?.type === 'item') {
        items.push(got.item)
      }
    }
    const url = URL.createObjectURL(new Blob([serializeLastPassCsv(items)], { type: 'text/csv' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'off-grid-vault.csv'
    a.click()
    URL.revokeObjectURL(url)
    setStatus(`Exported ${items.length} items.`)
  }

  const button =
    'rounded-md border border-border-light px-3 py-1.5 text-label uppercase tracking-wider text-text-secondary hover:border-primary hover:text-primary'
  return (
    <Screen title="Import and export" onBack={props.onBack}>
      <div className="flex flex-col gap-2 p-3">
        <SectionLabel>Import from LastPass</SectionLabel>
        <p className="text-meta text-text-muted">
          In LastPass: Advanced Options, Export. Pick the CSV here. Logins, secure notes, cards and
          addresses come across into the desktop vault.
        </p>
        <label className={`${button} w-fit cursor-pointer`}>
          Choose CSV
          <input
            aria-label="LastPass CSV"
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => void importFile(e)}
          />
        </label>
        <SectionLabel>Export</SectionLabel>
        <button type="button" onClick={() => void exportFile()} className={`${button} w-fit`}>
          Export CSV
        </button>
        {status && (
          <p role="status" className="pt-2 text-meta text-text-secondary">
            {status}
          </p>
        )}
      </div>
    </Screen>
  )
}
