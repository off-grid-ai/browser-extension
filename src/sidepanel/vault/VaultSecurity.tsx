// Security check: the desktop's audit of weak, reused and old passwords, LastPass's
// "security dashboard". The desktop computes it; passwords never come to the panel for this.

import { useEffect, useState } from 'react'
import type { AuditResponse, ItemSummary } from '@shared/vault/protocol'
import { Screen, SectionLabel, Spinner } from '../ui'
import { vaultCall } from './useVault'

export function VaultSecurity(props: {
  readonly onBack: () => void
  readonly onOpen: (uuid: string) => void
}) {
  const [audit, setAudit] = useState<AuditResponse | null>(null)
  const [names, setNames] = useState<Record<string, ItemSummary>>({})
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void Promise.all([
      vaultCall({ type: 'audit' }),
      vaultCall({ type: 'list', kind: 'login' })
    ]).then(([a, list]) => {
      if (a?.type !== 'audit') {
        setError('The security check is not available right now.')
        return
      }
      setAudit(a)
      if (list?.type === 'items') {
        setNames(Object.fromEntries(list.entries.map((e) => [e.uuid, e])))
      }
    })
  }, [])

  const row = (uuid: string) => (
    <li key={uuid}>
      <button
        type="button"
        onClick={() => props.onOpen(uuid)}
        className="w-full rounded-md px-2 py-1.5 text-left text-h3 text-text-secondary hover:bg-surface-light"
      >
        {names[uuid]?.title ?? 'Unnamed'}
        <span className="ml-2 text-meta text-text-muted">{names[uuid]?.subtitle}</span>
      </button>
    </li>
  )

  return (
    <Screen title="Security check" onBack={props.onBack}>
      {!audit ? (
        <p className="flex items-center gap-2 p-4 text-meta text-text-muted">
          {error ?? (
            <>
              <Spinner /> Checking
            </>
          )}
        </p>
      ) : (
        <div className="p-3">
          <div className="flex items-baseline gap-2">
            <span aria-label="Security score" className="text-[40px] font-light text-primary">
              {audit.score}
            </span>
            <span className="text-meta text-text-muted">of 100</span>
          </div>
          <p className="text-meta text-text-muted">
            {audit.weak.length} weak, {audit.reused.length} reused{' '}
            {audit.reused.length === 1 ? 'group' : 'groups'}, {audit.old.length} not changed in a
            year.
          </p>
          {audit.weak.length > 0 && (
            <>
              <SectionLabel>Weak passwords</SectionLabel>
              <ul>{audit.weak.map(row)}</ul>
            </>
          )}
          {audit.reused.map((group, i) => (
            <div key={group.join()}>
              <SectionLabel>Same password, group {i + 1}</SectionLabel>
              <ul>{group.map(row)}</ul>
            </div>
          ))}
          {audit.old.length > 0 && (
            <>
              <SectionLabel>Old passwords</SectionLabel>
              <ul>{audit.old.map(row)}</ul>
            </>
          )}
        </div>
      )}
    </Screen>
  )
}
