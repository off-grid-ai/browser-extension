// Settings > Remote: run chat on one of Off Grid AI Desktop's saved remote servers, or on this
// machine. Only switching: adding a server, choosing its models and its API key stay in the
// desktop's own Remote tab, so no key or full endpoint ever reaches the browser.

import { UPDATE_DESKTOP } from '@shared/desktop/settings-options'
import { CheckCircle } from '@phosphor-icons/react'
import { AnimatePresence, motion } from 'motion/react'
import type { RemoteSettings as Remote } from '@shared/bridge/settings'
import { DesktopSection } from './DesktopSection'
import { OpenDesktopLink } from './OpenDesktopLink'
import { useDesktopSettings } from './useDesktopSettings'
import { SectionLabel } from './ui'
import { Group, Row, TAP, Toggle, useArrive } from './alive-controls'

const CHECK_SPRING = { type: 'spring', stiffness: 480, damping: 26 } as const

export function RemoteSettings() {
  const settings = useDesktopSettings('remote')
  const arrive = useArrive()
  return (
    <DesktopSection value={settings.value} error={settings.error} what="remote servers">
      {(remote: Remote) =>
        remote.servers.length === 0 ? (
          <motion.div {...arrive()} className="flex flex-col gap-1.5 pt-3">
            <p className="text-meta text-text-muted">
              No remote servers yet. Add one in Off Grid AI Desktop, Settings &gt; Remote.
            </p>
            <OpenDesktopLink />
          </motion.div>
        ) : (
          <>
            <Group index={0}>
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
            </Group>
            <Group index={1}>
              <SectionLabel>Saved servers</SectionLabel>
              <ul>
                {remote.servers.map((server, index) => {
                  const current = remote.active && remote.activeServerId === server.id
                  return (
                    <motion.li
                      key={server.id}
                      {...arrive(index)}
                      className="border-b border-border/70"
                    >
                      <motion.button
                        type="button"
                        aria-pressed={current}
                        disabled={server.available !== true}
                        title={
                          server.reasonIfNot ??
                          (server.available === undefined ? UPDATE_DESKTOP : undefined)
                        }
                        onClick={() => settings.change({ use: server.id })}
                        {...(server.available === true ? { whileTap: TAP } : {})}
                        className={`group flex w-full items-center gap-2 rounded-md px-2 py-2.5 text-left transition-[background-color,box-shadow] duration-300 enabled:hover:bg-surface-light disabled:opacity-50 ${current ? 'shadow-[inset_2px_0_0_rgb(var(--og-rgb-primary)/0.9)]' : ''}`}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-h3 text-text-secondary transition-colors duration-300 group-enabled:group-hover:text-text">
                            {server.name}
                          </span>
                          <span className="block truncate text-meta text-text-muted">
                            {server.host}
                            {server.model ? ` · ${server.model}` : ''}
                            {server.reasonIfNot ??
                              (server.available === undefined ? UPDATE_DESKTOP : '')}
                          </span>
                        </span>
                        <AnimatePresence initial={false}>
                          {current && (
                            <motion.span
                              key="current"
                              initial={{ opacity: 0, scale: 0.4, rotate: -45 }}
                              animate={{ opacity: 1, scale: 1, rotate: 0 }}
                              exit={{ opacity: 0, scale: 0.4 }}
                              transition={CHECK_SPRING}
                              className="flex shrink-0 drop-shadow-[0_0_8px_rgb(var(--og-rgb-primary)/0.6)]"
                            >
                              <CheckCircle size={16} weight="fill" className="text-primary" />
                            </motion.span>
                          )}
                        </AnimatePresence>
                      </motion.button>
                    </motion.li>
                  )
                })}
              </ul>
            </Group>
          </>
        )
      }
    </DesktopSection>
  )
}
