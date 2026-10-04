// Settings > Tools and Settings > Connectors: Off Grid AI Desktop's own tool switches and MCP
// connectors (its Tools and Connectors tabs), read and changed over the paired link.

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

export function ConnectorsSettings() {
  const settings = useDesktopSettings('connectors')
  return (
    <DesktopSection value={settings.value} error={settings.error} what="connectors">
      {(value: Connectors) => (
        <>
          {value.connectors.length === 0 && (
            <p className="pt-4 text-meta text-text-muted">No connectors yet.</p>
          )}
          {value.connectors.map((c) => (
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
      )}
    </DesktopSection>
  )
}
