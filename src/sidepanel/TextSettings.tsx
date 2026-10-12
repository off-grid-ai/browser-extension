// Desktop owns Text choices and saves. Render its corrected response over the paired bridge.
import type { TextSettings as Text } from '@shared/bridge/settings'
import { KV_CACHE_TYPES, NUMERIC_SETTINGS } from '@shared/gateway/settings'
import { reasoningBudgetLabel } from '@shared/gateway/text-settings'
import { currentOnly, desktopOptions, modelOptions } from '@shared/desktop/settings-options'
import { useDesktopSettings } from './useDesktopSettings'
import { Row, SectionLabel, Select, Slider, Spinner, Toggle } from './ui'

export function TextSettings() {
  const handle = useDesktopSettings('text')
  const settings = handle.value
  const status = handle.error
  const change = handle.change
  if (!settings) {
    if (settings === null) {
      return (
        <p className="pt-4 text-meta text-text-muted">
          Pair with Off Grid AI Desktop in Settings &gt; Desktop to change Text settings.
        </p>
      )
    }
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
            onClick={() => window.dispatchEvent(new Event('focus'))}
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
      <fieldset>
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
          <input
            type="number"
            aria-label="Context window"
            key={settings.ctxSize}
            defaultValue={settings.ctxSize ?? 16384}
            min={1}
            max={1048576}
            onBlur={(e) => change({ ctxSize: Number(e.target.value) })}
            className="w-24 rounded-md border border-border-light bg-background p-1 text-meta text-text-secondary"
          />
        </Row>
        <Row label="Max output" hint="0 uses the model limit">
          <input
            type="number"
            aria-label="Max output"
            key={settings.maxTokens}
            defaultValue={settings.maxTokens ?? 0}
            min={0}
            max={1048576}
            onBlur={(e) => change({ maxTokens: Number(e.target.value) })}
            className="w-24 rounded-md border border-border-light bg-background p-1 text-meta text-text-secondary"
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
            options={desktopOptions(
              settings.options?.thinkingBudgets,
              settings.reasoningBudget ?? 0,
              reasoningBudgetLabel
            )}
            onChange={(v) => change({ reasoningBudget: v })}
          />
        </Row>
        <SectionLabel>System prompt</SectionLabel>
        <textarea
          aria-label="System prompt"
          key={settings.systemPrompt}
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
  readonly settings: Text
  readonly change: (patch: Record<string, unknown>) => void
}) {
  const { settings, change } = props
  const drafts =
    settings.speculativeDecoding === 'dflash'
      ? settings.options?.dflashModels
      : settings.options?.draftModels
  const mode = settings.speculativeDecoding ?? 'off'
  return (
    <>
      <Row label="Speculative decoding" hint="N-gram needs no second model">
        <Select
          label="Speculative decoding"
          value={mode}
          options={settings.options?.speculativeModes ?? currentOnly(mode)}
          onChange={(v) => change({ speculativeDecoding: v })}
        />
      </Row>
      {(mode === 'draft' || mode === 'dflash') && (
        <Row label="Draft model" hint="A smaller GGUF with the same tokenizer">
          <Select
            label="Draft model"
            value={settings.draftModel ?? ''}
            options={modelOptions(drafts, settings.draftModel ?? '')}
            onChange={(v) => change({ draftModel: v })}
          />
        </Row>
      )}
    </>
  )
}
