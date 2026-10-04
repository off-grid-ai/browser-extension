// Gateway reachability and the chat-capable model list, for the panel header.
// A shell (excluded from coverage): capability rules are shared/gateway/client.ts.

import { useCallback, useEffect, useState } from 'react'
import type { Model, ProbeResult } from '@shared/messaging/contracts'
import { isChatCapable } from '@shared/gateway/client'
import type { GatewayState } from '@/ui/GatewayBadge'
import { rpc } from './rpc'

export interface GatewayInfo {
  readonly state: GatewayState
  readonly models: readonly Model[]
  readonly modelId: string
  setModelId(id: string): void
  /** Why the gateway is down, when it is. */
  readonly problem: string | null
  /** Re-check, e.g. after the active model changed on the Models screen. */
  refresh(): void
}

export function useGateway(): GatewayInfo {
  const [state, setState] = useState<GatewayState>('checking')
  const [models, setModels] = useState<Model[]>([])
  const [modelId, setModelId] = useState('')
  const [problem, setProblem] = useState<string | null>(null)

  const probe = useCallback((isCancelled: () => boolean = () => false) => {
    void rpc<ProbeResult>({ type: 'probe' }).then((result) => {
      if (isCancelled()) {
        return
      }
      if (!result?.reachable) {
        setState('down')
        setProblem(result ? result.error.message : null)
        return
      }
      setState('up')
      setProblem(null)
      // Only models that can take a chat turn.
      const usable = result.models.filter(isChatCapable)
      setModels(usable)
      setModelId((current) =>
        usable.some((m) => m.id === current) ? current : (usable[0]?.id ?? '')
      )
    })
  }, [])

  useEffect(() => {
    let cancelled = false
    probe(() => cancelled)
    return () => {
      cancelled = true
    }
  }, [probe])

  return { state, models, modelId, setModelId, problem, refresh: () => probe() }
}
