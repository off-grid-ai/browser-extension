// Gateway reachability, the chat model list, and what will work right now.
// A shell (excluded from coverage): capability rules are shared/gateway/features.ts and the
// tool probe is shared/agent/probe.ts.

import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Model, ProbeResult, ToolProbeResult } from '@shared/messaging/contracts'
import { isChatCapable } from '@shared/gateway/client'
import { featuresFrom, type Features } from '@shared/features'
import type { GatewayState } from '@/ui/GatewayBadge'
import { rpc } from './rpc'

export interface GatewayInfo {
  readonly state: GatewayState
  /** Chat-capable models, for the picker. */
  readonly models: readonly Model[]
  readonly modelId: string
  setModelId(id: string): void
  /** What the panel can offer, given what the desktop has installed and active. */
  readonly features: Features
  /** Why the gateway is down, when it is. */
  readonly problem: string | null
  /** Re-check, e.g. after the active model changed on the Models screen. */
  refresh(): void
}

export function useGateway(): GatewayInfo {
  const [state, setState] = useState<GatewayState>('checking')
  const [all, setAll] = useState<Model[]>([])
  const [modelId, setModelId] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [toolSupport, setToolSupport] = useState<Record<string, ToolProbeResult>>({})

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
      setAll(result.models)
      const usable = result.models.filter(isChatCapable)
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

  // Ask the chosen model once whether it calls tools (cached by the worker per model).
  useEffect(() => {
    if (!modelId || toolSupport[modelId]) {
      return
    }
    void rpc<ToolProbeResult>({ type: 'tools.probe', model: modelId }).then((answer) => {
      setToolSupport((s) => ({ ...s, [modelId]: answer ?? 'unknown' }))
    })
  }, [modelId, toolSupport])

  const features = useMemo((): Features => {
    const base = featuresFrom(all, modelId)
    const probed = toolSupport[modelId]
    // The probe is exact where the list is not: it overrides 'maybe' either way.
    return probed === 'yes' || probed === 'no' ? { ...base, tools: probed } : base
  }, [all, modelId, toolSupport])

  return {
    state,
    models: useMemo(() => all.filter(isChatCapable), [all]),
    modelId,
    setModelId,
    features,
    problem,
    refresh: () => probe()
  }
}
