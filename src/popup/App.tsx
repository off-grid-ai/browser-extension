// The popup shell.
//
// Renders IMMEDIATELY and lets the gateway probe resolve underneath — a popup that shows
// a spinner before anything is a broken popup (CLAUDE.md, "Design"). The reachability
// state is the one thing worth showing first, because "desktop app not running" is the
// single most common reason this extension does nothing.

import { useEffect, useState } from 'react'
import browser from 'webextension-polyfill'
import { envelope } from '@shared/messaging/contracts'
import type { ClassifiedError, Model, ProbeResult } from '@shared/messaging/contracts'

type Probe =
  | { status: 'checking' }
  | { status: 'up'; models: Model[] }
  | { status: 'down'; error: ClassifiedError }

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
    <main className="flex flex-col gap-4 p-4">
      <header className="flex items-baseline justify-between">
        <h1 className="text-sm font-medium tracking-tight">Off Grid AI</h1>
        <GatewayBadge probe={probe} />
      </header>

      {probe.status === 'down' ? (
        <p className="text-xs leading-relaxed text-neutral-400">{probe.error.message}</p>
      ) : (
        <p className="text-xs leading-relaxed text-neutral-400">
          {probe.status === 'up'
            ? `${probe.models.length} model${probe.models.length === 1 ? '' : 's'} available on this machine.`
            : 'Checking the local gateway.'}
        </p>
      )}
    </main>
  )
}

function GatewayBadge({ probe }: { probe: Probe }) {
  const label = probe.status === 'up' ? 'Local' : probe.status === 'down' ? 'Offline' : '...'
  const tone = probe.status === 'up' ? 'text-emerald-400' : 'text-neutral-500'
  return <span className={`text-[10px] uppercase tracking-wider ${tone}`}>{label}</span>
}
