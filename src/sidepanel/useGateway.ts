// Gateway reachability, the chat model list, and what will work right now.
// Desktop supplies active-model identity, choices and availability.

import { describe, type GatewayFailure } from '@shared/gateway/errors'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ActionResult, InventoryResult, Model, ProbeResult } from '@shared/messaging/contracts'
import { textModelChoices, type TextModelChoices } from '@shared/gateway/model-cards'
import type { TextSettings } from '@shared/bridge/settings'
import { isChatCapable } from '@shared/gateway/client'
import { featuresFrom, type Features } from '@shared/features'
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
  /** The kind of failure: only an unreachable desktop is "away"; no model is not offline. */
  readonly failure: GatewayFailure | null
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
  const [failure, setFailure] = useState<GatewayFailure | null>(null)
  const [text, setText] = useState<TextSettings | undefined>(undefined)
  const [choices, setChoices] = useState<TextModelChoices | null>(null)
  const [switching, setSwitching] = useState<string | null>(null)

  const loadChoices = useCallback(async (isCancelled: () => boolean = () => false) => {
    const [inventory, settings] = await Promise.all([
      rpc<InventoryResult>({ type: 'models.inventory' }),
      rpc<TextSettings | null>({ type: 'desktop.settings.get', section: 'text' })
    ])
    if (isCancelled()) {
      return
    }
    setChoices(inventory?.ok ? textModelChoices(inventory.value) : null)
    const activeModelId =
      settings?.activeModelId === undefined
        ? inventory?.ok
          ? inventory.value.active.text
          : null
        : settings.activeModelId
    setText({ ...settings, activeModelId })
    setModelId(activeModelId ?? '')
  }, [])

  const probe = useCallback((isCancelled: () => boolean = () => false) => {
    void rpc<ProbeResult>({ type: 'probe' }).then((result) => {
      if (isCancelled()) {
        return
      }
      if (!result?.reachable) {
        setState('down')
        // No answer at all is still a failure to say: never a blank panel.
        setProblem(result ? result.error.message : describe('gateway-unreachable').message)
        setFailure(result ? result.error.kind : 'gateway-unreachable')
        return
      }
      setState('up')
      setProblem(null)
      setFailure(null)
      setAll(result.models)
    })
  }, [])

  useEffect(() => {
    let cancelled = false
    setState('checking')
    setAll([])
    setModelId('')
    setText(undefined)
    setChoices(null)
    setSwitching(null)
    setProblem(null)
    setFailure(null)
    probe(() => cancelled)
    void loadChoices(() => cancelled)
    // The probe runs again with each re-read: a desktop that goes away mid-session is seen
    // within seconds, and the chat comes back by itself when it returns.
    const reread = () => {
      probe(() => cancelled)
      void loadChoices(() => cancelled)
    }
    window.addEventListener('focus', reread)
    const timer = setInterval(reread, 5000)
    return () => {
      window.removeEventListener('focus', reread)
      clearInterval(timer)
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
        if (
          inventory?.ok &&
          inventory.value.modelsByTab?.text?.some((choice) => choice.id === id && choice.active)
        ) {
          setChoices(textModelChoices(inventory.value))
          break
        }
      }
      probe()
      await loadChoices()
      setSwitching(null)
      return null
    },
    [probe, loadChoices]
  )

  const features = useMemo((): Features => featuresFrom(all, text), [all, text])

  return {
    state,
    models: useMemo(
      () => all.filter((model) => isChatCapable(model, text?.activeModelId)),
      [all, text]
    ),
    modelId,
    setModelId,
    features,
    problem,
    failure,
    refresh: () => {
      probe()
      void loadChoices()
    },
    choices,
    switching,
    switchTo
  }
}
