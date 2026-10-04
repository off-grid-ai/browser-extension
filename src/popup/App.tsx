// The popup: gateway status and the way into the chat panel.
//
// Renders IMMEDIATELY and lets the gateway probe resolve underneath — a popup that shows a
// spinner before anything is a broken popup (CLAUDE.md, "Design"). The reachability state is
// the one thing worth showing first, because "desktop app not running" is the single most
// common reason this extension does nothing.

import { featuresFrom, readySummary } from '@shared/features'
import { useEffect, useState } from 'react'
import browser from 'webextension-polyfill'
import { envelope } from '@shared/messaging/contracts'
import type { ClassifiedError, Model, ProbeResult } from '@shared/messaging/contracts'
import { GatewayBadge, type GatewayState } from '@/ui/GatewayBadge'
import { Mark } from '@/ui/Mark'

type Probe =
  | { status: 'checking' }
  | { status: 'up'; models: Model[] }
  | { status: 'down'; error: ClassifiedError }

const STATE: Record<Probe['status'], GatewayState> = {
  checking: 'checking',
  up: 'up',
  down: 'down'
}

/**
 * Open the chat panel.
 *
 * Called directly from the click handler, NOT via a message to the worker: sidePanel.open()
 * requires a user-gesture context and a runtime round-trip loses it. The same click is also
 * what confers activeTab for this tab, which is what makes the panel's later page-text and
 * capture requests work despite Chromium bug 40916430.
 */
async function openPanel(): Promise<void> {
  const chromeApi = (
    globalThis as unknown as {
      chrome?: { sidePanel?: { open: (o: { windowId?: number }) => Promise<void> } }
    }
  ).chrome

  if (chromeApi?.sidePanel) {
    const current = await browser.windows.getCurrent()
    await chromeApi.sidePanel.open({
      ...(current.id === undefined ? {} : { windowId: current.id })
    })
    window.close()
    return
  }

  // Firefox: sidebarAction, which has no per-window open — toggling is the expected verb.
  const sidebar = (
    globalThis as unknown as { browser?: { sidebarAction?: { toggle: () => Promise<void> } } }
  ).browser?.sidebarAction
  await sidebar?.toggle()
  window.close()
}

export function App() {
  const [probe, setProbe] = useState<Probe>({ status: 'checking' })

  useEffect(() => {
    let cancelled = false
    browser.runtime
      .sendMessage(envelope({ type: 'probe' }))
      .then((reply) => {
        if (cancelled) {
          return
        }
        const result = (reply as { payload?: ProbeResult } | undefined)?.payload
        if (!result) {
          return
        }
        if (result.reachable) {
          setProbe({ status: 'up', models: result.models })
        } else {
          setProbe({ status: 'down', error: result.error })
        }
      })
      .catch(() => {
        // The worker is asleep or the message never landed. Surfacing the generic
        // unreachable copy is right: from the user's side it is the same situation.
        if (!cancelled) {
          setProbe({
            status: 'down',
            error: {
              kind: 'gateway-unreachable',
              message: 'Off Grid AI Desktop is not running. Start it, then reopen this popup.',
              retryable: true
            }
          })
        }
      })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <main className="flex flex-col gap-4 bg-background p-4 font-mono">
      <header className="flex items-center justify-between">
        <h1 className="flex items-center gap-2 text-h2 font-light tracking-tight text-text">
          <Mark size={20} />
          Off Grid AI
        </h1>
        <GatewayBadge state={STATE[probe.status]} />
      </header>

      <p className="text-h3 leading-relaxed text-text-secondary">
        {probe.status === 'down'
          ? probe.error.message
          : probe.status === 'up'
            ? readySummary(featuresFrom(probe.models))
            : 'Checking the local gateway.'}
      </p>

      <button
        type="button"
        onClick={() => void openPanel()}
        className="rounded-md bg-primary px-3 py-1.5 text-label uppercase tracking-wider text-background hover:bg-primary-light active:scale-95"
      >
        Open chat
      </button>
    </main>
  )
}
