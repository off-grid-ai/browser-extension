// Settings use the desktop's tabs within the narrow browser panel.
//
//   Text     the desktop's runtime settings, read and written over the paired bridge. One copy of
//            the truth: change temperature here and the desktop app shows it too.
//   Voice, Image, Transcription, Tasks, Tools, Connectors: the
//            desktop's own settings over the paired link (MediaSettings, TasksSettings,
//            ToolsSettings).
//   Desktop  the private link to Off Grid AI Desktop.
//   General  panel behaviour and local data.
//

import { Trash } from '@phosphor-icons/react'
import { motion } from 'motion/react'
import { IconButton } from './IconButton'
import { useEffect, useId, useState } from 'react'
import browser from 'webextension-polyfill'
import { configuredGateway, desktopEndpoint } from '@shared/gateway/endpoint'
import type { VoicesResult } from '@shared/messaging/contracts'
import { activeLocale, LOCALES, msg, resolveLocale, t } from '@offgrid/i18n'
import { FEATURE_SWITCHES, type Prefs, type ThemeMode } from '@shared/prefs/prefs'
import {
  returnedToLanguageSetting,
  returningToLanguageSetting,
  returnToLanguageSetting
} from './languageReturn'
import { rpc } from './rpc'
import { TextSettings } from './TextSettings'
import { DesktopSettings } from './DesktopPairing'
import { TasksSettings } from './TasksSettings'
import { RemoteSettings } from './RemoteSettings'
import { ConnectorsSettings, ToolsSettings } from './ToolsSettings'
import { DesktopVoiceSettings, ImageSettings, TranscriptionSettings } from './MediaSettings'
import { PillTabs, Screen, SectionLabel, Select, TabPanel } from './ui'
import { Group, Row, StatusLine, TAP, Toggle } from './alive-controls'
import { StickyBar } from './alive-states'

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

// Each language by its own name, so anyone can find theirs whatever the panel shows now.
const languageOptions = (): readonly { value: string; label: string }[] => [
  { value: '', label: t('Browser language') },
  ...LOCALES.map((l) => ({ value: l.code, label: l.name }))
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
  const [tab, setTab] = useState<Tab>(() =>
    returningToLanguageSetting() ? 'general' : props.setupOnly ? 'desktop' : 'text'
  )
  useEffect(() => returnedToLanguageSetting(), [])
  const tabsId = useId()
  return (
    <Screen title={props.setupOnly ? 'Off Grid AI Pro' : 'Settings'} onBack={props.onBack}>
      <StickyBar className="og-settings-tabs px-3 py-2">
        <PillTabs
          label="Settings section"
          idBase={tabsId}
          tabs={
            props.setupOnly
              ? TABS.filter((item) => item.id === 'desktop' || item.id === 'general')
              : TABS
          }
          value={tab}
          onChange={setTab}
        />
      </StickyBar>
      <TabPanel idBase={tabsId} value={tab} className="px-3 pb-6">
        {tab === 'text' && <TextSettings />}
        {tab === 'voice' && <VoiceSettings />}
        {tab === 'image' && <ImageSettings />}
        {tab === 'transcription' && <TranscriptionSettings />}
        {tab === 'remote' && <RemoteSettings />}
        {tab === 'tasks' && <TasksSettings />}
        {tab === 'tools' && <ToolsSettings />}
        {tab === 'connectors' && <ConnectorsSettings />}
        {tab === 'desktop' && (
          <DesktopSettings prefs={props.prefs} onPrefs={props.onPrefs} onOpenTab={setTab} />
        )}
        {tab === 'general' && <GeneralSettings {...props} />}
      </TabPanel>
    </Screen>
  )
}

function VoiceSettings() {
  const [voices, setVoices] = useState<string[] | null>(null)
  useEffect(() => {
    void rpc<VoicesResult>({ type: 'voices' }).then((r) => setVoices(r?.ok ? r.value : []))
  }, [])
  return <DesktopVoiceSettings voices={voices} />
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
      {/* One row each: a heading above every row only repeated the row's own title. */}
      <Group index={0}>
        <Row label="Theme" hint={msg("System follows your computer's light or dark setting")}>
          <Select
            label="Theme"
            value={props.prefs.theme}
            options={THEME_OPTIONS}
            onChange={(theme) => props.onPrefs({ theme })}
          />
        </Row>
        <Row label="Language" hint={msg("Browser language follows your browser's setting")}>
          <Select
            label="Language"
            value={props.prefs.language ?? ''}
            options={languageOptions()}
            onChange={(language) => {
              // Only a new language remounts the panel; the same one in other words changes nothing.
              const next = resolveLocale(navigator.languages, language || undefined)
              if (next.code !== activeLocale().code) {
                returnToLanguageSetting()
              }
              props.onPrefs({ language })
            }}
          />
        </Row>
        <Row label="Show generation details" hint="Model, speed and tokens under each answer">
          <Toggle
            label="Show generation details"
            checked={props.prefs.showGenerationDetails}
            onChange={(v) => props.onPrefs({ showGenerationDetails: v })}
          />
        </Row>
        <Row label="Enter sends" hint="Off: Ctrl or Cmd + Enter sends">
          <Toggle
            label="Enter sends"
            checked={props.prefs.enterToSend}
            onChange={(v) => props.onPrefs({ enterToSend: v })}
          />
        </Row>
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
      </Group>
      {/* Off means gone from this browser: no offers or help on pages, no panel screen. */}
      <Group index={1} className="mt-2">
        <SectionLabel>Features</SectionLabel>
        {FEATURE_SWITCHES.map((f) => (
          <Row key={f.id} label={f.name} hint={f.does}>
            <Toggle
              label={f.name}
              checked={props.prefs.features[f.id]}
              onChange={(on) =>
                props.onPrefs({ features: { ...props.prefs.features, [f.id]: on } })
              }
            />
          </Row>
        ))}
      </Group>
      <Group index={2} className="mt-2">
        <SectionLabel>Connection</SectionLabel>
        <label className="flex flex-col gap-1.5">
          <span className="text-h3 text-text-secondary">Desktop address</span>
          <span className="flex items-center gap-2">
            <input
              aria-label="Desktop address"
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              placeholder="100.100.12.42:7878"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              className="min-w-0 flex-1 rounded-md border border-border-light bg-surface/60 px-2.5 py-1.5 text-h3 text-text backdrop-blur-sm hover:border-text-disabled focus:border-primary focus:outline-none"
            />
            <motion.button
              type="button"
              whileTap={TAP}
              onClick={() => void saveAddress()}
              aria-label="Save address"
              className="shrink-0 rounded-md border border-primary px-2.5 py-1.5 text-h3 text-primary hover:bg-primary/10 hover:shadow-[0_0_18px_-8px_rgb(var(--og-rgb-primary)/0.8)]"
            >
              Save
            </motion.button>
          </span>
        </label>
        <p className="mt-1.5 text-meta text-text-muted">
          Use this computer, a LAN IP address, or the desktop's Tailscale address. Connect both
          devices to the same private network. The default port is 7878.
        </p>
        <StatusLine text={connectionNotice} className="mt-1.5 text-meta text-text-secondary" />
      </Group>
    </>
  )
}
