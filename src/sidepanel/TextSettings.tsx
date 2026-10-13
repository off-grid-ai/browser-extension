// Desktop owns Text choices and saves. Render its corrected response over the paired bridge.
import type { TextSettings as Text } from '@shared/bridge/settings'
import { KV_CACHE_TYPES, NUMERIC_SETTINGS } from '@shared/gateway/settings'
import { reasoningBudgetLabel } from '@shared/gateway/text-settings'
import { currentOnly, desktopOptions, modelOptions } from '@shared/desktop/settings-options'
import { motion } from 'motion/react'
import { useDesktopSettings } from './useDesktopSettings'
import { SectionLabel, Select } from './ui'
import { Choice, Group, Row, Slider, StatusLine, TAP, Toggle, useArrive } from './alive-controls'
import { RowsSkeleton, Working } from './alive-states'

const KV_OPTIONS = KV_CACHE_TYPES.map((t) => ({ id: t, label: t }))

const NUMBER =
  'w-24 rounded-md border border-border-light bg-surface/60 p-1 text-meta tabular-nums text-text-secondary backdrop-blur-sm transition-colors hover:border-text-disabled focus:border-primary focus:outline-none'

export function TextSettings() {
  const handle = useDesktopSettings('text')
  const settings = handle.value
  const status = handle.error
  const change = handle.change
  if (!settings) {
    return <NotReady settings={settings} status={status} />
  }
  const sampling = NUMERIC_SETTINGS.filter((s) => !s.reloads)
  const advanced = NUMERIC_SETTINGS.filter((s) => s.reloads)
  return (
    <>
      <StatusLine text={status} className="pt-3 text-meta text-text-muted" />
      <fieldset>
        <Group index={0}>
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
              className={NUMBER}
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
              className={NUMBER}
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
        </Group>
        <Group index={1}>
          <SectionLabel>System prompt</SectionLabel>
          <p className="whitespace-pre-wrap break-words text-h3 text-text-secondary">
            {settings.systemPrompt ?? ''}
          </p>
          <p className="pt-1 text-meta text-text-muted">
            Edit the system prompt in Off Grid AI Desktop.
          </p>
        </Group>
        <Group index={2}>
          <SectionLabel>Advanced (reloads the model)</SectionLabel>
          <Row label="KV cache">
            <Choice
              label="KV cache"
              value={settings.kvCacheType ?? ('' as (typeof KV_CACHE_TYPES)[number])}
              options={KV_OPTIONS}
              onChange={(kvCacheType) => change({ kvCacheType })}
            />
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
        </Group>
      </fieldset>
    </>
  )
}

/** Not paired, still loading, or the desktop's refusal with a way to try again. */
function NotReady(props: { readonly settings: null | undefined; readonly status: string | null }) {
  const arrive = useArrive()
  if (props.settings === null) {
    return (
      <motion.p {...arrive()} className="pt-4 text-meta text-text-muted">
        Pair with Off Grid AI Desktop in Settings &gt; Desktop to change Text settings.
      </motion.p>
    )
  }
  if (!props.status) {
    return (
      <div>
        <Working>Loading settings</Working>
        <RowsSkeleton rows={5} />
      </div>
    )
  }
  return (
    <div className="flex flex-col items-start gap-3 pt-4">
      <StatusLine
        text={props.status}
        className="flex items-center gap-2 text-h3 leading-relaxed text-text-secondary"
      />
      <motion.button
        type="button"
        whileTap={TAP}
        onClick={() => window.dispatchEvent(new Event('focus'))}
        className="rounded-md border border-primary px-3 py-2 text-h3 text-primary hover:bg-primary/10 hover:shadow-[0_0_18px_-8px_rgb(var(--og-rgb-primary)/0.8)]"
      >
        Retry
      </motion.button>
    </div>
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
