// Settings, laid out like Off Grid AI Desktop's: its tabs (Text, Image, Voice, Transcription,
// Remote, Tasks, Tools, Connectors), then Desktop (the link) and General (this panel).
//
//   Text     the desktop's runtime settings, read and written over /v1/settings. One copy of
//            the truth: change temperature here and the desktop app shows it too.
//   Voice    read-aloud voice and speed (voice list from /v1/audio/voices).
//   Image, Transcription, Tasks, Tools, Connectors, and the desktop half of Voice: the
//            desktop's own settings over the paired link (MediaSettings, TasksSettings,
//            ToolsSettings).
//   Desktop  the private link to Off Grid AI Desktop.
//   General  panel behaviour and local data.
//
// Ranges, clamping and "does this restart the model" are shared/gateway/settings.ts (tested).

import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  LlmSettings,
  SettingsPatch,
  SettingsResult,
  VoicesResult
} from '@shared/messaging/contracts'
import {
  contextOptions,
  KV_CACHE_TYPES,
  MAX_OUTPUT_TOKENS,
  NUMERIC_SETTINGS,
  patchReloads
} from '@shared/gateway/settings'
import { SPEECH_RATES, type Prefs, type ThemeMode } from '@shared/prefs/prefs'
import { rpc } from './rpc'
import { DesktopSettings } from './DesktopPairing'
import { TasksSettings } from './TasksSettings'
import { RemoteSettings } from './RemoteSettings'
import { ConnectorsSettings, ToolsSettings } from './ToolsSettings'
import { DesktopVoiceSettings, ImageSettings, TranscriptionSettings } from './MediaSettings'
import { PillTabs, Row, Screen, SectionLabel, Select, Slider, Spinner, Toggle } from './ui'

// The desktop's tabs, in its order, then this panel's own.
type Tab =
  | 'text'
  | 'image'
  | 'voice'
  | 'transcription'
  | 'remote'
  | 'tasks'
  | 'tools'
  | 'connectors'
  | 'desktop'
  | 'general'
const TABS: readonly { id: Tab; label: string }[] = [
  { id: 'text', label: 'Text' },
  { id: 'image', label: 'Image' },
  { id: 'voice', label: 'Voice' },
  { id: 'transcription', label: 'Transcription' },
  { id: 'remote', label: 'Remote' },
  { id: 'tasks', label: 'Tasks' },
  { id: 'tools', label: 'Tools' },
  { id: 'connectors', label: 'Connectors' },
  { id: 'desktop', label: 'Desktop' },
  { id: 'general', label: 'General' }
]

const SAVE_DELAY_MS = 400

const THEME_OPTIONS: readonly { value: ThemeMode; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' }
]

export interface SettingsScreenProps {
  readonly onBack: () => void
  readonly prefs: Prefs
  readonly onPrefs: (change: Partial<Prefs>) => void
  readonly onDeleteAllChats: () => void
  readonly chatCount: number
}

export function SettingsScreen(props: SettingsScreenProps) {
  const [tab, setTab] = useState<Tab>('text')
  return (
    <Screen title="Settings" onBack={props.onBack}>
      <div className="px-3 pt-3">
        <PillTabs label="Settings section" tabs={TABS} value={tab} onChange={setTab} />
      </div>
      <div className="px-3 pb-6">
        {tab === 'text' && <TextSettings />}
        {tab === 'voice' && <VoiceSettings prefs={props.prefs} onPrefs={props.onPrefs} />}
        {tab === 'image' && <ImageSettings />}
        {tab === 'transcription' && <TranscriptionSettings />}
        {tab === 'remote' && <RemoteSettings />}
        {tab === 'tasks' && <TasksSettings />}
        {tab === 'tools' && <ToolsSettings />}
        {tab === 'connectors' && <ConnectorsSettings />}
        {tab === 'desktop' && <DesktopSettings prefs={props.prefs} onPrefs={props.onPrefs} />}
        {tab === 'general' && <GeneralSettings {...props} />}
      </div>
    </Screen>
  )
}

function useGatewaySettings() {
  const [settings, setSettings] = useState<LlmSettings | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const pending = useRef<SettingsPatch>({})
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    void rpc<SettingsResult>({ type: 'settings.get' }).then((r) => {
      if (r?.ok) {
        setSettings(r.value)
      } else {
        setStatus(r?.error.message ?? 'Off Grid AI Desktop is not reachable.')
      }
    })
  }, [])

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

  return { settings, status, change }
}

function TextSettings() {
  const { settings, status, change } = useGatewaySettings()
  if (!settings) {
    return (
      <p role="status" className="flex items-center gap-2 pt-4 text-meta text-text-muted">
        {status ?? (
          <>
            <Spinner /> Loading settings
          </>
        )}
      </p>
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
      <SectionLabel>Generation</SectionLabel>
      {sampling.map((s) => (
        <Slider
          key={s.key}
          label={s.label}
          min={s.min}
          max={s.max}
          step={s.step}
          value={settings[s.key] ?? s.min}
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
          onChange={(v) => change({ ctxSize: v })}
        />
      </Row>
      <Row label="Max output">
        <Select
          label="Max output"
          value={settings.maxTokens ?? 0}
          options={MAX_OUTPUT_TOKENS.map((n) => ({ value: n, label: n === 0 ? 'Auto' : `${n}` }))}
          onChange={(v) => change({ maxTokens: v })}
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
      {advanced.map((s) => (
        <Slider
          key={s.key}
          label={s.label}
          min={s.min}
          max={s.max}
          step={s.step}
          value={settings[s.key] ?? s.min}
          onChange={(v) => change({ [s.key]: v })}
          {...(s.hint ? { hint: s.hint } : {})}
        />
      ))}
    </>
  )
}

function VoiceSettings(props: { prefs: Prefs; onPrefs: (change: Partial<Prefs>) => void }) {
  const [voices, setVoices] = useState<string[] | null>(null)
  useEffect(() => {
    void rpc<VoicesResult>({ type: 'voices' }).then((r) => setVoices(r?.ok ? r.value : []))
  }, [])
  return (
    <>
      <SectionLabel>Read aloud</SectionLabel>
      <Row label="Voice" hint="Kokoro, running on your machine">
        {voices === null ? (
          <Spinner />
        ) : (
          <Select
            label="Voice"
            value={props.prefs.voice ?? ''}
            options={[
              { value: '', label: 'Desktop default' },
              ...voices.map((v) => ({ value: v, label: v }))
            ]}
            onChange={(v) => props.onPrefs({ voice: v })}
          />
        )}
      </Row>
      <Row label="Speed">
        <Select
          label="Speed"
          value={props.prefs.speechRate}
          options={SPEECH_RATES.map((r) => ({ value: r, label: `${r}x` }))}
          onChange={(v) => props.onPrefs({ speechRate: v })}
        />
      </Row>
      <Row label="Read answers automatically" hint="Speaks each answer when it finishes">
        <Toggle
          label="Read answers automatically"
          checked={props.prefs.autoRead}
          onChange={(v) => props.onPrefs({ autoRead: v })}
        />
      </Row>
      <DesktopVoiceSettings voices={voices ?? []} />
    </>
  )
}

function GeneralSettings(props: SettingsScreenProps) {
  return (
    <>
      <SectionLabel>Appearance</SectionLabel>
      <Row label="Theme" hint="System follows your computer's light or dark setting">
        <Select
          label="Theme"
          value={props.prefs.theme}
          options={THEME_OPTIONS}
          onChange={(theme) => props.onPrefs({ theme })}
        />
      </Row>
      <SectionLabel>Composer</SectionLabel>
      <Row label="Enter sends" hint="Off: Ctrl or Cmd + Enter sends">
        <Toggle
          label="Enter sends"
          checked={props.prefs.enterToSend}
          onChange={(v) => props.onPrefs({ enterToSend: v })}
        />
      </Row>
      <SectionLabel>Data</SectionLabel>
      <Row
        label="Chats on this device"
        hint={`${props.chatCount} saved in this browser. Nothing is sent anywhere.`}
      >
        <button
          type="button"
          disabled={props.chatCount === 0}
          onClick={() => {
            if (window.confirm('Delete every saved chat in this browser?')) {
              props.onDeleteAllChats()
            }
          }}
          className="rounded-md border border-border-light px-2.5 py-1 text-meta uppercase tracking-wider text-text-muted hover:border-error hover:text-error disabled:opacity-40"
        >
          Delete all
        </button>
      </Row>
      <SectionLabel>Connection</SectionLabel>
      <p className="text-meta leading-relaxed text-text-muted">
        Gateway: 127.0.0.1:7878 (Off Grid AI Desktop). host_permissions lists loopback and nothing
        else, so this extension cannot reach a remote server.
      </p>
    </>
  )
}
