// Import from LastPass (its CSV export) and export the same format. Parsing and mapping are
// shared/vault/csv.ts; imported items go to the desktop vault, never to browser storage.

import { useState, type ChangeEvent } from 'react'
import { Screen, SectionLabel } from '../ui'
import { vaultCall } from './useVault'

export function VaultTransfer(props: { readonly onBack: () => void }) {
  const [status, setStatus] = useState<string | null>(null)

  const importFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) {
      return
    }
    if (file.size > 500_000) {
      setStatus('Choose a CSV smaller than 500 KB.')
      return
    }
    setStatus('Importing into Desktop...')
    const result = await vaultCall({ type: 'importCsv', text: await file.text() })
    setStatus(
      result?.type === 'imported'
        ? `Imported ${result.saved} items. Skipped ${result.skipped}. Failed ${result.failed}.`
        : result?.type === 'error'
          ? result.message
          : 'The import did not complete. Check the vault in Desktop before you try again.'
    )
  }

  const exportFile = async () => {
    if (!window.confirm('The export is a plain-text file with every password in it. Continue?')) {
      return
    }
    const result = await vaultCall({ type: 'exportCsv' })
    if (result?.type !== 'exported') {
      setStatus('The vault could not export.')
      return
    }
    const url = URL.createObjectURL(new Blob([result.text], { type: 'text/csv' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'off-grid-vault.csv'
    a.click()
    URL.revokeObjectURL(url)
    setStatus(`Exported ${result.count} items.`)
  }

  const button =
    'rounded-md border border-border-light px-3 py-1.5 text-label uppercase tracking-wider text-text-secondary hover:border-primary hover:text-primary'
  return (
    <Screen title="Import and export" onBack={props.onBack}>
      <div className="flex flex-col gap-2 p-3">
        <SectionLabel>Import from LastPass</SectionLabel>
        <p className="text-meta text-text-muted">
          In LastPass: Advanced Options, Export. Pick the CSV here. Desktop imports logins and
          secure notes. Unsupported items are skipped and counted.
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
