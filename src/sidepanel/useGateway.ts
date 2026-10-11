// Gateway reachability, the chat model list, and what will work right now.
// A shell (excluded from coverage): capability rules are shared/gateway/features.ts and the
// tool probe is shared/agent/probe.ts.

import { useCallback, useEffect, useMemo, useState } from 'react'
import type {
  ActionResult,
  InventoryResult,
  Model,
  ProbeResult,
  ToolProbeResult
} from '@shared/messaging/contracts'
import { textModelChoices, type TextModelChoices } from '@shared/gateway/model-cards'
import { isChatCapable } from '@shared/gateway/client'
import { featuresFrom, withToolProbe, type Features } from '@shared/features'
/** Whether the desktop's gateway answered. */
export type GatewayState = 'checking' | 'up' | 'down'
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
  /** Every text model the user can switch to: on this device and remote. */
  readonly choices: TextModelChoices | null
  /** The catalog id being switched to, while the desktop loads it. */
  readonly switching: string | null
  /** Make a model the desktop's active text model, like "Use" on OGAD's Models screen. */
  switchTo(id: string): Promise<string | null>
}

export function useGateway(address?: string): GatewayInfo {
  const [state, setState] = useState<GatewayState>('checking')
  const [all, setAll] = useState<Model[]>([])
  const [modelId, setModelId] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [toolSupport, setToolSupport] = useState<Record<string, ToolProbeResult>>({})
  const [choices, setChoices] = useState<TextModelChoices | null>(null)
  const [switching, setSwitching] = useState<string | null>(null)

  const loadChoices = useCallback(async (isCancelled: () => boolean = () => false) => {
    const inventory = await rpc<InventoryResult>({ type: 'models.inventory' })
    if (isCancelled()) {
      return
    }
    setChoices(inventory?.ok ? textModelChoices(inventory.value) : null)
  }, [])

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
    setState('checking')
    setAll([])
    setModelId('')
    setToolSupport({})
    setChoices(null)
    setSwitching(null)
    setProblem(null)
    probe(() => cancelled)
    void loadChoices(() => cancelled)
    return () => {
      cancelled = true
    }
  }, [probe, loadChoices, address])

  const switchTo = useCallback(
    async (id: string): Promise<string | null> => {
      setSwitching(id)
      const result = await rpc<ActionResult>({ type: 'models.activate', id, kind: 'text' })
      if (!result?.ok) {
        setSwitching(null)
        return result?.error.message ?? 'Could not switch models.'
      }
      // The desktop reloads the runtime; re-read until the new model is the active one.
      for (let i = 0; i < 30; i++) {
        await new Promise((r) => setTimeout(r, i === 0 ? 300 : 1000))
        const inventory = await rpc<InventoryResult>({ type: 'models.inventory' })
        if (inventory?.ok && inventory.value.active.text === id) {
          setChoices(textModelChoices(inventory.value))
          break
        }
      }
      probe()
      setSwitching(null)
      return null
    },
    [probe]
  )

  // Ask the chosen model once whether it calls tools (cached by the worker per model).
  // Only when the model list does not say; a listed capability is the desktop's own answer.
  const listedTools = featuresFrom(all, modelId).tools
  useEffect(() => {
    if (!modelId || toolSupport[modelId] || listedTools !== 'maybe') {
      return
    }
    void rpc<ToolProbeResult>({ type: 'tools.probe', model: modelId }).then((answer) => {
      setToolSupport((s) => ({ ...s, [modelId]: answer ?? 'unknown' }))
    })
  }, [modelId, toolSupport, listedTools])

  const features = useMemo(
    (): Features => withToolProbe(featuresFrom(all, modelId), toolSupport[modelId]),
    [all, modelId, toolSupport]
  )

  return {
    state,
    models: useMemo(() => all.filter(isChatCapable), [all]),
    modelId,
    setModelId,
    features,
    problem,
    refresh: () => {
      probe()
      void loadChoices()
    },
    choices,
    switching,
    switchTo
  }
}
