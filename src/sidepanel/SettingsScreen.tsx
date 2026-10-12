// Settings use the desktop's tabs within the narrow browser panel.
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

import { Trash } from '@phosphor-icons/react'
import { IconButton } from './IconButton'
import { useEffect, useId, useState } from 'react'
import browser from 'webextension-polyfill'
import { configuredGateway, desktopEndpoint } from '@shared/gateway/endpoint'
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
  readonly setupOnly?: boolean
  readonly onBack: () => void
  readonly prefs: Prefs
  readonly onPrefs: (change: Partial<Prefs>) => void
  readonly chatCount: number
  readonly onClearCache?: () => void
}

export function SettingsScreen(props: SettingsScreenProps) {
  const [tab, setTab] = useState<Tab>(props.setupOnly ? 'desktop' : 'text')
  const tabsId = useId()
  const remote = !['127.0.0.1', 'localhost', '[::1]'].includes(
    new URL(configuredGateway(props.prefs.desktopAddress)).hostname
  )
  return (
    <Screen title={props.setupOnly ? 'Off Grid AI Pro' : 'Settings'} onBack={props.onBack}>
      <div className="og-settings-tabs px-3 pt-3">
        <PillTabs
          label="Settings section"
          idBase={tabsId}
          tabs={
            props.setupOnly ? TABS.filter((t) => t.id === 'desktop' || t.id === 'general') : TABS
          }
          value={tab}
          onChange={setTab}
        />
      </div>
      <TabPanel idBase={tabsId} value={tab} className="px-3 pb-6">
        {tab === 'text' && <TextSettings remote={remote} />}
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
      <Row label="Voice" hint="Kokoro, running on your selected desktop">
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
  const [address, setAddress] = useState(() => configuredGateway(props.prefs.desktopAddress))
  const [connectionNotice, setConnectionNotice] = useState<string | null>(null)
  useEffect(() => {
    setAddress(configuredGateway(props.prefs.desktopAddress))
  }, [props.prefs.desktopAddress])
  const saveAddress = async () => {
    const endpoint = desktopEndpoint(address)
    if (!endpoint) {
      setConnectionNotice('Enter a desktop IP address or machine name, with an optional port.')
      return
    }
    try {
      const allowed = await browser.permissions.request({
        origins: [`${new URL(endpoint).origin}/*`]
      })
      if (!allowed) {
        setConnectionNotice(
          'Browser access was not granted. The connection address was not changed.'
        )
        return
      }
      props.onPrefs({ desktopAddress: endpoint })
      setAddress(endpoint)
      setConnectionNotice('Address saved. Open Desktop settings to check the link or pair.')
    } catch {
      setConnectionNotice('Could not save the connection address. Try again.')
    }
  }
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
        label="Browser chat cache"
        hint={`${props.chatCount} cached in this browser. Clear this browser's copy. Your chats stay in Off Grid AI Desktop.`}
      >
        {props.onClearCache && (
          <IconButton label="Clear" onClick={props.onClearCache} disabled={props.chatCount === 0}>
            <Trash size={16} />
          </IconButton>
        )}
      </Row>
      <SectionLabel>Connection</SectionLabel>
      <label className="flex flex-col gap-2">
        <span className="text-h3 text-text-secondary">Desktop address</span>
        <input
          aria-label="Desktop address"
          value={address}
          onChange={(event) => setAddress(event.target.value)}
          placeholder="100.100.12.42:7878"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className="min-w-0 w-full rounded-md border border-border-light bg-background px-3 py-2 text-h3 text-text focus:border-primary focus:outline-none"
        />
      </label>
      <p className="mt-2 text-h3 leading-relaxed text-text-secondary">
        Use this computer, a LAN IP address, or the desktop's Tailscale address. Connect both
        devices to the same private network. The default port is 7878.
      </p>
      <button
        type="button"
        onClick={() => void saveAddress()}
        className="og-press mt-3 rounded-md border border-primary px-3 py-2 text-h3 text-primary hover:bg-primary/10"
      >
        Save address
      </button>
      {connectionNotice && (
        <p role="status" className="mt-2 text-h3 leading-relaxed text-text-secondary">
          {connectionNotice}
        </p>
      )}
    </>
  )
}
