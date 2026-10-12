// Settings > Remote: run chat on one of Off Grid AI Desktop's saved remote servers, or on this
// machine. Only switching: adding a server, choosing its models and its API key stay in the
// desktop's own Remote tab, so no key or full endpoint ever reaches the browser.

import { UPDATE_DESKTOP } from '@shared/desktop/settings-options'
import { CheckCircle } from '@phosphor-icons/react'
import type { RemoteSettings as Remote } from '@shared/bridge/settings'
import { DesktopSection } from './DesktopSection'
import { useDesktopSettings } from './useDesktopSettings'
import { Row, SectionLabel, Toggle } from './ui'

export function RemoteSettings() {
  const settings = useDesktopSettings('remote')
  return (
    <DesktopSection value={settings.value} error={settings.error} what="remote servers">
      {(remote: Remote) =>
        remote.servers.length === 0 ? (
          <p className="pt-4 text-meta leading-relaxed text-text-muted">
            No remote servers yet. Add one in Off Grid AI Desktop, Settings &gt; Remote.
          </p>
        ) : (
          <>
            <Row label="Use remote server" hint="Chat runs on the server instead of this machine">
              <Toggle
                label="Use remote server"
                checked={remote.active}
                disabled={
                  !remote.active && !remote.servers.some((server) => server.available === true)
                }
                onChange={(on) =>
                  settings.change(
                    on
                      ? {
                          use:
                            remote.activeServerId ??
                            remote.servers.find((server) => server.available === true)?.id
                        }
                      : { off: true }
                  )
                }
              />
            </Row>
            <SectionLabel>Saved servers</SectionLabel>
            <ul>
              {remote.servers.map((server) => {
                const current = remote.active && remote.activeServerId === server.id
                return (
                  <li key={server.id} className="border-b border-border">
                    <button
                      type="button"
                      aria-pressed={current}
                      disabled={server.available !== true}
                      title={
                        server.reasonIfNot ??
                        (server.available === undefined ? UPDATE_DESKTOP : undefined)
                      }
                      onClick={() => settings.change({ use: server.id })}
                      className="flex w-full items-center gap-2 py-2.5 text-left disabled:opacity-50"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block text-h3 text-text-secondary">{server.name}</span>
                        <span className="block truncate text-meta text-text-muted">
                          {server.host}
                          {server.model ? ` · ${server.model}` : ''}
                          {server.reasonIfNot ??
                            (server.available === undefined ? UPDATE_DESKTOP : '')}
                        </span>
                      </span>
                      {current && (
                        <CheckCircle size={16} weight="fill" className="shrink-0 text-primary" />
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          </>
        )
      }
    </DesktopSection>
  )
}
