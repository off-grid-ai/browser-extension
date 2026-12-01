// Settings > Tools and Settings > Connectors: Off Grid AI Desktop's own tool switches, its
// connected accounts and its MCP connectors (its Tools and Integrations), read and changed over
// the paired link. Accounts are signed in to on the desktop; here they can be switched or removed.

import { OpenDesktopLink } from './OpenDesktopLink'
import { useState } from 'react'
import { Plus, Trash } from '@phosphor-icons/react'
import { AnimatePresence, motion } from 'motion/react'
import { AutoHeight } from '@offgrid/operator-ui/operator/presence'
import type {
  ConnectorsSettings as Connectors,
  ToolsSettings as Tools
} from '@shared/bridge/settings'
import { DesktopSection } from './DesktopSection'
import { IconButton } from './IconButton'
import { useDesktopSettings } from './useDesktopSettings'
import { SectionLabel } from './ui'
import { BASE, EASE, Group, Row, TAP, Toggle, useArrive } from './alive-controls'
import {
  accountMissing,
  accountsAttention,
  accountStatus,
  splitAccounts,
  type DesktopConnector
} from '@shared/desktop/accounts'

export function ToolsSettings() {
  const settings = useDesktopSettings('tools')
  const arrive = useArrive()
  return (
    <DesktopSection value={settings.value} error={settings.error} what="tools">
      {(tools: Tools) => (
        <>
          <Group index={0}>
            <Row label="Enable tools" hint="Let the model call the desktop's tools in chat">
              <Toggle
                label="Enable tools"
                checked={tools.enabled}
                onChange={(enabled) => settings.change({ enabled })}
              />
            </Row>
          </Group>
          {/* Each switch wakes only while tools are on, so the list visibly follows the master. */}
          <Group
            index={1}
            className={`transition-opacity duration-500 ${tools.enabled ? '' : 'opacity-55'}`}
          >
            <SectionLabel>Tools</SectionLabel>
            {tools.tools.map((tool, index) => (
              <motion.div key={tool.name} {...arrive(index)}>
                <Row label={tool.name} hint={tool.description}>
                  <Toggle
                    label={tool.name}
                    checked={tool.enabled}
                    onChange={(enabled) => settings.change({ tool: { name: tool.name, enabled } })}
                  />
                </Row>
              </motion.div>
            ))}
          </Group>
        </>
      )}
    </DesktopSection>
  )
}

const input =
  'w-full rounded-md border border-border-light bg-surface/60 px-2 py-1.5 text-h3 text-text backdrop-blur-sm placeholder:text-text-disabled hover:border-text-disabled focus:border-primary focus:outline-none'

// The confirm rises out of the row; the rows below follow with layout (transforms only).
const REVEAL = {
  initial: { opacity: 0, y: -6, filter: 'blur(4px)' },
  animate: { opacity: 1, y: 0, filter: 'blur(0px)' },
  exit: { opacity: 0, y: -6, filter: 'blur(4px)' },
  transition: { duration: BASE, ease: EASE }
} as const

function AddConnector(props: { readonly onAdd: (name: string, url: string) => void }) {
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const ready = name.trim() !== '' && /^https?:\/\/\S+$/.test(url.trim())
  return (
    // Name, address and add on one line: three stacked rows for a two-field form was most of the tab.
    <div className="flex items-center gap-2 py-2">
      <input
        aria-label="Connector name"
        placeholder="Name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        className={`${input} w-24! shrink-0`}
      />
      <input
        aria-label="MCP HTTP URL"
        placeholder="https://example.com/mcp"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        className={`${input} min-w-0 flex-1`}
      />
      <motion.button
        type="button"
        disabled={!ready}
        aria-label="Add connector"
        title="Add connector"
        {...(ready ? { whileTap: TAP } : {})}
        onClick={() => {
          props.onAdd(name.trim(), url.trim())
          setName('')
          setUrl('')
        }}
        className="group grid size-8 shrink-0 place-items-center rounded-md bg-primary text-background transition-[opacity,box-shadow] duration-300 enabled:hover:shadow-[0_0_20px_-6px_rgb(var(--og-rgb-primary)/0.9)] disabled:opacity-40"
      >
        <Plus
          size={14}
          weight="bold"
          className="transition-transform duration-300 group-enabled:group-hover:rotate-90"
        />
      </motion.button>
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
    <div role="group" aria-label={account.name} className="group border-b border-border/70 py-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-h3 text-text-secondary transition-colors duration-300 group-hover:text-text">
            {account.name}
          </p>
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
      <AutoHeight>
        <AnimatePresence initial={false}>
          {confirming && (
            <motion.div key="confirm" {...REVEAL}>
              <div
                role="alertdialog"
                aria-label={`Remove ${account.name}?`}
                className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-border-light bg-surface/60 p-2 backdrop-blur-sm"
              >
                <p className="text-meta text-text-secondary">
                  Remove it from Off Grid AI Desktop? It forgets the sign-in.
                </p>
                <span className="flex gap-1">
                  <motion.button
                    type="button"
                    whileTap={TAP}
                    onClick={() => setConfirming(false)}
                    className="rounded-md px-2 py-1 text-meta text-text-secondary hover:bg-surface-light hover:text-text"
                  >
                    Keep
                  </motion.button>
                  <motion.button
                    type="button"
                    whileTap={TAP}
                    onClick={() => {
                      setConfirming(false)
                      props.onRemove()
                    }}
                    className="rounded-md bg-primary px-2 py-1 text-meta text-background hover:shadow-[0_0_16px_-6px_rgb(var(--og-rgb-primary)/0.9)]"
                  >
                    Remove
                  </motion.button>
                </span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </AutoHeight>
    </div>
  )
}

/** A removed row leaves sideways and its neighbours close the gap together. */
const GONE = { opacity: 0, x: -12, filter: 'blur(4px)', transition: { duration: 0.25, ease: EASE } }

export function ConnectorsSettings() {
  const settings = useDesktopSettings('connectors')
  const arrive = useArrive()
  return (
    <DesktopSection value={settings.value} error={settings.error} what="connectors">
      {(value: Connectors) => {
        const { accounts, connectors } = splitAccounts(value.connectors)
        const attention = accountsAttention(accounts)
        return (
          <>
            <Group index={0}>
              <SectionLabel>Accounts</SectionLabel>
              {attention && <p className="py-1 text-meta text-warning">{attention}</p>}
              <AnimatePresence>
                {accounts.map((a, index) => (
                  <motion.div key={a.id} layout {...arrive(index)} exit={GONE}>
                    <AccountRow
                      account={a}
                      onEnabled={(enabled) =>
                        settings.change({ setEnabled: { id: a.id, enabled } })
                      }
                      onRemove={() => settings.change({ remove: a.id })}
                    />
                  </motion.div>
                ))}
              </AnimatePresence>
              <p className="py-2 text-meta leading-relaxed text-text-muted">
                {accounts.length ? '' : 'No accounts yet. '}Add Google, Microsoft and Obsidian
                accounts in Off Grid AI Desktop, Integrations. Accounts are read live when asked and
                nothing from them is saved to memory.
              </p>
              <OpenDesktopLink />
            </Group>
            <Group index={1}>
              <SectionLabel>Connectors</SectionLabel>
              {connectors.length === 0 && (
                <p className="pt-2 text-meta text-text-muted">No connectors yet.</p>
              )}
              <AnimatePresence>
                {connectors.map((c, index) => (
                  <motion.div key={c.id} layout {...arrive(index)} exit={GONE}>
                    <Row label={c.name} hint={c.url}>
                      <span className="flex items-center gap-1">
                        <Toggle
                          label={c.name}
                          checked={c.enabled}
                          onChange={(enabled) =>
                            settings.change({ setEnabled: { id: c.id, enabled } })
                          }
                        />
                        <IconButton
                          label={`Remove ${c.name}`}
                          onClick={() => settings.change({ remove: c.id })}
                        >
                          <Trash size={14} />
                        </IconButton>
                      </span>
                    </Row>
                  </motion.div>
                ))}
              </AnimatePresence>
            </Group>
            <Group index={2}>
              <SectionLabel>Add an HTTP connector</SectionLabel>
              <AddConnector onAdd={(name, url) => settings.change({ add: { name, url } })} />
            </Group>
          </>
        )
      }}
    </DesktopSection>
  )
}
