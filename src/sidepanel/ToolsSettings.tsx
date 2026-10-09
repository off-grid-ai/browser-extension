// Settings > Tools and Settings > Connectors: Off Grid AI Desktop's own tool switches, its
// connected accounts and its MCP connectors (its Tools and Integrations), read and changed over
// the paired link. Accounts are signed in to on the desktop; here they can be switched or removed.

import { useState } from 'react'
import { Plus, Trash } from '@phosphor-icons/react'
import type {
  ConnectorsSettings as Connectors,
  ToolsSettings as Tools
} from '@shared/bridge/settings'
import { DesktopSection } from './DesktopSection'
import { IconButton } from './IconButton'
import { useDesktopSettings } from './useDesktopSettings'
import { Row, SectionLabel, Toggle } from './ui'
import {
  accountMissing,
  accountsAttention,
  accountStatus,
  splitAccounts,
  type DesktopConnector
} from '@shared/desktop/accounts'

export function ToolsSettings() {
  const settings = useDesktopSettings('tools')
  return (
    <DesktopSection value={settings.value} error={settings.error} what="tools">
      {(tools: Tools) => (
        <>
          <Row label="Enable tools" hint="Let the model call the desktop's tools in chat">
            <Toggle
              label="Enable tools"
              checked={tools.enabled}
              onChange={(enabled) => settings.change({ enabled })}
            />
          </Row>
          <SectionLabel>Tools</SectionLabel>
          {tools.tools.map((tool) => (
            <Row key={tool.name} label={tool.name} hint={tool.description}>
              <Toggle
                label={tool.name}
                checked={tool.enabled}
                onChange={(enabled) => settings.change({ tool: { name: tool.name, enabled } })}
              />
            </Row>
          ))}
        </>
      )}
    </DesktopSection>
  )
}

const input =
  'w-full rounded-md border border-border-light bg-background px-2 py-1.5 text-h3 text-text placeholder:text-text-disabled focus:border-primary focus:outline-none'

function AddConnector(props: { readonly onAdd: (name: string, url: string) => void }) {
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const ready = name.trim() !== '' && /^https?:\/\/\S+$/.test(url.trim())
  return (
    <div className="flex flex-col gap-2 py-2">
      <input
        aria-label="Connector name"
        placeholder="Name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        className={input}
      />
      <input
        aria-label="MCP HTTP URL"
        placeholder="https://example.com/mcp"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        className={input}
      />
      <button
        type="button"
        disabled={!ready}
        onClick={() => {
          props.onAdd(name.trim(), url.trim())
          setName('')
          setUrl('')
        }}
        className="flex items-center gap-1.5 self-start rounded-md bg-primary px-3 py-1.5 text-label uppercase tracking-wider text-background disabled:opacity-40"
      >
        <Plus size={12} weight="bold" /> Add connector
      </button>
    </div>
  )
}

/** One account: how it stands and what it reads, with on/off and a remove that asks first. */
function AccountRow(props: {
  readonly account: DesktopConnector
  readonly onEnabled: (enabled: boolean) => void
  readonly onRemove: () => void
}) {
  const { account } = props
  const [confirming, setConfirming] = useState(false)
  const missing = accountMissing(account)
  return (
    <div role="group" aria-label={account.name} className="border-b border-border-light py-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-h3 text-text">{account.name}</p>
          <p
            className={`text-meta ${account.health === 'needs-sign-in' ? 'text-warning' : 'text-text-muted'}`}
          >
            {accountStatus(account)}
          </p>
          {missing && <p className="text-meta text-text-muted">{missing}</p>}
        </div>
        <span className="flex shrink-0 items-center gap-1">
          <Toggle label={account.name} checked={account.enabled} onChange={props.onEnabled} />
          <IconButton label={`Remove ${account.name}`} onClick={() => setConfirming(true)}>
            <Trash size={14} />
          </IconButton>
        </span>
      </div>
      {confirming && (
        <div
          role="alertdialog"
          aria-label={`Remove ${account.name}?`}
          className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-border-light p-2"
        >
          <p className="text-meta text-text-secondary">
            Remove it from Off Grid AI Desktop? It forgets the sign-in.
          </p>
          <span className="flex gap-1">
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="rounded-md px-2 py-1 text-meta text-text-secondary hover:text-text"
            >
              Keep
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirming(false)
                props.onRemove()
              }}
              className="rounded-md bg-primary px-2 py-1 text-meta text-background"
            >
              Remove
            </button>
          </span>
        </div>
      )}
    </div>
  )
}

export function ConnectorsSettings() {
  const settings = useDesktopSettings('connectors')
  return (
    <DesktopSection value={settings.value} error={settings.error} what="connectors">
      {(value: Connectors) => {
        const { accounts, connectors } = splitAccounts(value.connectors)
        const attention = accountsAttention(accounts)
        return (
          <>
            <SectionLabel>Accounts</SectionLabel>
            {attention && <p className="py-1 text-meta text-warning">{attention}</p>}
            {accounts.map((a) => (
              <AccountRow
                key={a.id}
                account={a}
                onEnabled={(enabled) => settings.change({ setEnabled: { id: a.id, enabled } })}
                onRemove={() => settings.change({ remove: a.id })}
              />
            ))}
            <p className="py-2 text-meta text-text-muted">
              {accounts.length ? '' : 'No accounts yet. '}Add Google, Microsoft and Obsidian
              accounts in Off Grid AI Desktop, Integrations. Accounts are read live when asked and
              nothing from them is saved to memory.
            </p>
            <SectionLabel>Connectors</SectionLabel>
            {connectors.length === 0 && (
              <p className="pt-2 text-meta text-text-muted">No connectors yet.</p>
            )}
            {connectors.map((c) => (
              <Row key={c.id} label={c.name} hint={c.url}>
                <span className="flex items-center gap-1">
                  <Toggle
                    label={c.name}
                    checked={c.enabled}
                    onChange={(enabled) => settings.change({ setEnabled: { id: c.id, enabled } })}
                  />
                  <IconButton
                    label={`Remove ${c.name}`}
                    onClick={() => settings.change({ remove: c.id })}
                  >
                    <Trash size={14} />
                  </IconButton>
                </span>
              </Row>
            ))}
            <SectionLabel>Add an HTTP connector</SectionLabel>
            <AddConnector onAdd={(name, url) => settings.change({ add: { name, url } })} />
          </>
        )
      }}
    </DesktopSection>
  )
}
