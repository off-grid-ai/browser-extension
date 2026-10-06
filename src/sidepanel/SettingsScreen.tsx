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

import { useEffect, useId, useState } from 'react'
import type { VoicesResult } from '@shared/messaging/contracts'
import { SPEECH_RATES, type Prefs, type ThemeMode } from '@shared/prefs/prefs'
import { rpc } from './rpc'
import { TextSettings } from './TextSettings'
import { DesktopSettings } from './DesktopPairing'
import { TasksSettings } from './TasksSettings'
import { RemoteSettings } from './RemoteSettings'
import { ConnectorsSettings, ToolsSettings } from './ToolsSettings'
import { DesktopVoiceSettings, ImageSettings, TranscriptionSettings } from './MediaSettings'
import { PillTabs, Row, Screen, SectionLabel, Select, Spinner, TabPanel, Toggle } from './ui'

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
  const tabsId = useId()
  return (
    <Screen title="Settings" onBack={props.onBack}>
      <div className="px-3 pt-3">
        <PillTabs
          label="Settings section"
          idBase={tabsId}
          tabs={TABS}
          value={tab}
          onChange={setTab}
        />
      </div>
      <TabPanel idBase={tabsId} value={tab} className="px-3 pb-6">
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
      </TabPanel>
    </Screen>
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
      <SectionLabel>Answers</SectionLabel>
      <Row label="Show generation details" hint="Model, speed and tokens under each answer">
        <Toggle
          label="Show generation details"
          checked={props.prefs.showGenerationDetails}
          onChange={(v) => props.onPrefs({ showGenerationDetails: v })}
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
        hint={`${props.chatCount} saved in this browser. When paired, they also sync to Off Grid AI Desktop over the local link. Delete all clears this browser only.`}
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
