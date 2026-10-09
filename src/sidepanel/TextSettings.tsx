// Settings > Text: the desktop's runtime model settings, read and written over /v1/settings.
// One copy of the truth: change temperature here and the desktop shows it too. Ranges,
// clamping, the thinking-budget ceiling and "does this restart the model" are
// shared/gateway/settings.ts (tested).

import { useCallback, useEffect, useRef, useState } from 'react'
import type { LlmSettings, SettingsPatch, SettingsResult } from '@shared/messaging/contracts'
import {
  contextOptions,
  KV_CACHE_TYPES,
  MAX_OUTPUT_TOKENS,
  NUMERIC_SETTINGS,
  patchReloads
} from '@shared/gateway/settings'
import {
  draftModelOptions,
  reasoningBudgetLabel,
  reasoningBudgetOptions,
  speculativeChange,
  speculativeOptions,
  withBudgetFit
} from '@shared/gateway/text-settings'
import { rpc } from './rpc'
import { Row, SectionLabel, Select, Slider, Spinner, Toggle } from './ui'

const SAVE_DELAY_MS = 400

function useGatewaySettings() {
  const [settings, setSettings] = useState<LlmSettings | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const pending = useRef<SettingsPatch>({})
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const refresh = useCallback(async () => {
    setStatus(null)
    const r = await rpc<SettingsResult>({ type: 'settings.get' })
    if (r?.ok) {
      setSettings(r.value)
    } else {
      setStatus(
        r && !r.ok && r.error.kind === 'gateway-unreachable'
          ? 'Cannot reach Off Grid AI Desktop. Check the connection address and private network, then select Retry.'
          : (r?.error.message ??
              'Cannot reach Off Grid AI Desktop. Start the desktop app, then select Retry.')
      )
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  // Optimistic: the control moves immediately, the write is debounced so a dragged slider
  // sends one request, not fifty. A reload-triggering change says so while it applies.
  const change = useCallback((patch: SettingsPatch) => {
    setSettings((s) => (s ? { ...s, ...patch } : s))
    pending.current = { ...pending.current, ...patch }
    if (timer.current) {
      clearTimeout(timer.current)
    }
    timer.current = setTimeout(() => {
      const toSend = pending.current
      pending.current = {}
      setStatus(patchReloads(toSend) ? 'Restarting the model with the new settings' : 'Saving')
      void rpc<SettingsResult>({ type: 'settings.update', patch: toSend }).then((r) => {
        if (r?.ok) {
          setSettings(r.value)
          setStatus('Saved to Off Grid AI Desktop')
        } else {
          setStatus(r?.error.message ?? 'Could not save.')
        }
      })
    }, SAVE_DELAY_MS)
  }, [])

  return { settings, status, change, refresh }
}

export function TextSettings(props: { remote?: boolean }) {
  const { settings, status, change, refresh } = useGatewaySettings()
  if (!settings) {
    return (
      <div className="flex flex-col items-start gap-3 pt-4">
        <p
          role="status"
          className="flex items-center gap-2 text-h3 leading-relaxed text-text-secondary"
        >
          {status ?? (
            <>
              <Spinner /> Loading settings
            </>
          )}
        </p>
        {status && (
          <button
            type="button"
            onClick={() => void refresh()}
            className="og-press rounded-md border border-primary px-3 py-2 text-h3 text-primary hover:bg-primary/10"
          >
            Retry
          </button>
        )}
      </div>
    )
  }
  const sampling = NUMERIC_SETTINGS.filter((s) => !s.reloads)
  const advanced = NUMERIC_SETTINGS.filter((s) => s.reloads)
  return (
    <>
      {status && (
        <p role="status" className="pt-3 text-meta text-text-muted">
          {status}
        </p>
      )}
      {props.remote && (
        <p className="pt-3 text-h3 leading-relaxed text-text-secondary">
          Text settings are read-only for remote desktops. Change them in Off Grid AI Desktop.
        </p>
      )}
      <fieldset disabled={props.remote}>
        <SectionLabel>Generation</SectionLabel>
        {sampling.map((s) => (
          <Slider
            key={s.key}
            label={s.label}
            min={s.min}
            max={s.max}
            step={s.step}
            value={settings[s.key] ?? s.fallback ?? s.min}
            onChange={(v) => change({ [s.key]: v })}
            {...(s.hint ? { hint: s.hint } : {})}
          />
        ))}
        <Row label="Context window" hint="16K suits page questions and chat">
          <Select
            label="Context window"
            value={settings.ctxSize ?? 16384}
            options={contextOptions(settings.modelMaxCtx).map((n) => ({
              value: n,
              label: `${n / 1024}K`
            }))}
            onChange={(v) => change(withBudgetFit(settings, { ctxSize: v }))}
          />
        </Row>
        <Row label="Max output">
          <Select
            label="Max output"
            value={settings.maxTokens ?? 0}
            options={MAX_OUTPUT_TOKENS.map((n) => ({ value: n, label: n === 0 ? 'Auto' : `${n}` }))}
            onChange={(v) => change(withBudgetFit(settings, { maxTokens: v }))}
          />
        </Row>
        <Row
          label="Thinking budget"
          hint={
            settings.reasoningBudget
              ? 'At the cap the model stops thinking and answers'
              : 'No cap: a thinking model may use the whole reply'
          }
        >
          <Select
            label="Thinking budget"
            value={settings.reasoningBudget ?? 0}
            options={reasoningBudgetOptions(settings).map((n) => ({
              value: n,
              label: reasoningBudgetLabel(n)
            }))}
            onChange={(v) => change({ reasoningBudget: v })}
          />
        </Row>
        <SectionLabel>System prompt</SectionLabel>
        <textarea
          aria-label="System prompt"
          defaultValue={settings.systemPrompt ?? ''}
          onBlur={(e) => {
            if (e.target.value !== (settings.systemPrompt ?? '')) {
              change({ systemPrompt: e.target.value })
            }
          }}
          rows={4}
          placeholder="Instructions every chat starts with"
          className="w-full resize-y rounded-md border border-border-light bg-background p-2 text-h3 text-text-secondary placeholder:text-text-disabled focus:border-primary focus:outline-none"
        />
        <SectionLabel>Advanced (reloads the model)</SectionLabel>
        <Row label="KV cache">
          <div className="flex gap-1">
            {KV_CACHE_TYPES.map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={settings.kvCacheType === t}
                onClick={() => change({ kvCacheType: t })}
                className={`rounded-md border px-2 py-0.5 text-meta ${
                  settings.kvCacheType === t
                    ? 'border-primary text-primary'
                    : 'border-border-light text-text-muted hover:text-text-secondary'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </Row>
        <Row label="FlashAttention" hint="Required by a quantized KV cache">
          <Toggle
            label="FlashAttention"
            checked={settings.flashAttn ?? false}
            onChange={(v) => change({ flashAttn: v })}
          />
        </Row>
        <SpeculativeRows settings={settings} change={change} />
        {advanced.map((s) => (
          <Slider
            key={s.key}
            label={s.label}
            min={s.min}
            max={s.max}
            step={s.step}
            value={settings[s.key] ?? s.fallback ?? s.min}
            onChange={(v) => change({ [s.key]: v })}
            {...(s.hint ? { hint: s.hint } : {})}
          />
        ))}
      </fieldset>
    </>
  )
}

function SpeculativeRows(props: {
  readonly settings: LlmSettings
  readonly change: (patch: SettingsPatch) => void
}) {
  const { settings, change } = props
  const drafts = draftModelOptions(settings)
  const mode = settings.speculativeDecoding ?? 'off'
  return (
    <>
      <Row label="Speculative decoding" hint="N-gram needs no second model">
        <Select
          label="Speculative decoding"
          value={mode}
          options={speculativeOptions(settings)}
          onChange={(v) => change(speculativeChange(settings, v))}
        />
      </Row>
      {(mode === 'draft' || mode === 'dflash') && (
        <Row label="Draft model" hint="A smaller GGUF with the same tokenizer">
          <Select
            label="Draft model"
            value={settings.draftModel ?? ''}
            options={
              drafts.length
                ? drafts.map((f) => ({ value: f, label: f }))
                : [{ value: '', label: 'No compatible model installed', disabled: true }]
            }
            onChange={(v) => change({ draftModel: v })}
          />
        </Row>
      )}
    </>
  )
}
