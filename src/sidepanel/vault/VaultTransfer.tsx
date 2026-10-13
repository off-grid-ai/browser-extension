// Import LastPass CSV through Desktop. Parsing, mapping, and storage stay there.

import { useState, type ChangeEvent } from 'react'
import { EXPORT_IN_DESKTOP_COPY, importSummaryText } from '@shared/vault/copy'
import { UploadSimple } from '@phosphor-icons/react'
import { Screen, SectionLabel } from '../ui'
import { Group, StatusLine } from '../alive-controls'
import { vaultCall } from './useVault'

const IMPORTING = 'Importing into Desktop...'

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
    setStatus(IMPORTING)
    const result = await vaultCall({ type: 'importCsv', text: await file.text() })
    setStatus(
      result?.type === 'imported'
        ? importSummaryText(result)
        : result?.type === 'error'
          ? result.message
          : 'The import did not complete. Check the vault in Desktop before you try again.'
    )
  }

  const button =
    'group flex items-center gap-1.5 rounded-md border border-border-light bg-surface/60 px-3 py-1.5 text-label uppercase tracking-wider text-text-secondary backdrop-blur-sm transition-[border-color,color,box-shadow,scale] duration-300 hover:border-primary hover:text-primary hover:shadow-[0_0_18px_-8px_rgb(var(--og-rgb-primary)/0.8)] active:scale-[0.97] focus-within:border-primary'
  return (
    <Screen title="Import and export" onBack={props.onBack}>
      <div className="flex flex-col gap-2 p-3">
        <Group index={0} className="flex flex-col gap-2">
          <SectionLabel>Import from LastPass</SectionLabel>
          <p className="text-meta text-text-muted">
            In LastPass: Advanced Options, Export. Pick the CSV here. Desktop imports logins and
            secure notes. Unsupported items are skipped and counted.
          </p>
          <label
            aria-busy={status === IMPORTING || undefined}
            className={`${button} w-fit cursor-pointer`}
          >
            <UploadSimple
              size={12}
              aria-hidden="true"
              className="transition-transform duration-300 group-hover:-translate-y-0.5"
            />
            Choose CSV
            <input
              aria-label="LastPass CSV"
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => void importFile(e)}
            />
          </label>
        </Group>
        <Group index={1} className="flex flex-col gap-2">
          <SectionLabel>Export</SectionLabel>
          <p className="text-meta text-text-muted">{EXPORT_IN_DESKTOP_COPY}</p>
        </Group>
        <StatusLine text={status} />
      </div>
    </Screen>
  )
}
