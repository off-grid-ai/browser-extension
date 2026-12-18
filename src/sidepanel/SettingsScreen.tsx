// Settings open on a short list; each row leads to its own page, and Back returns to the list.
//
//   General          how the panel looks and behaves, and this browser's copy of your chats.
//   Features         what is switched on in this browser.
//   Models           Text, Image, Voice, Transcription, Remote: the desktop's own settings, read and
//                    written over the paired link, so a change here shows in the desktop app too.
//   Tasks and tools  Tasks, Tools, Connectors, over the same link.
//   Desktop          the private link to Off Grid AI Desktop, and its address.

import {
  CaretRight,
  Cube,
  Desktop,
  SlidersHorizontal,
  ToggleRight,
  Wrench,
  type Icon
} from '@phosphor-icons/react'
import { motion } from 'motion/react'
import { useEffect, useId, useState } from 'react'
import type { VoicesResult } from '@shared/messaging/contracts'
import { msg } from '@offgrid/i18n'
import { returnedToLanguageSetting, returningToLanguageSetting } from './languageReturn'
import { rpc } from './rpc'
import {
  DesktopAddress,
  FeatureSettings,
  GeneralSettings,
  type SettingsScreenProps
} from './SettingsPages'
import { TextSettings } from './TextSettings'
import { DesktopSettings } from './DesktopPairing'
import { TasksSettings } from './TasksSettings'
import { RemoteSettings } from './RemoteSettings'
import { ConnectorsSettings, ToolsSettings } from './ToolsSettings'
import { DesktopVoiceSettings, ImageSettings, TranscriptionSettings } from './MediaSettings'
import { PillTabs, Screen, TabPanel } from './ui'
import { Group, TAP } from './alive-controls'
import { StickyBar } from './alive-states'

type Tab =
  'text' | 'image' | 'voice' | 'transcription' | 'remote' | 'tasks' | 'tools' | 'connectors'
export type PageId = 'general' | 'features' | 'models' | 'work' | 'desktop'

interface Page {
  readonly id: PageId
  readonly label: string
  readonly hint: string
  readonly icon: Icon
  /** A page of several sections shows them as tabs, in the desktop's order. */
  readonly tabs?: readonly { id: Tab; label: string }[]
  /** Shown before this browser is paired, too. */
  readonly setup?: boolean
}
const PAGES: readonly Page[] = [
  {
    id: 'general',
    label: 'General',
    hint: msg('Theme, language and chat'),
    icon: SlidersHorizontal,
    setup: true
  },
  {
    id: 'features',
    label: 'Features',
    hint: msg("Switch off what you don't use"),
    icon: ToggleRight,
    setup: true
  },
  {
    id: 'models',
    label: 'Models',
    hint: msg('Text, image, voice and transcription'),
    icon: Cube,
    tabs: [
      { id: 'text', label: 'Text' },
      { id: 'image', label: 'Image' },
      { id: 'voice', label: 'Voice' },
      { id: 'transcription', label: 'Transcription' },
      { id: 'remote', label: 'Remote' }
    ]
  },
  {
    id: 'work',
    label: 'Tasks and tools',
    hint: msg('What it can do for you, and your connectors'),
    icon: Wrench,
    tabs: [
      { id: 'tasks', label: 'Tasks' },
      { id: 'tools', label: 'Tools' },
      { id: 'connectors', label: 'Connectors' }
    ]
  },
  {
    id: 'desktop',
    label: 'Desktop',
    hint: msg('Pair this browser with your computer'),
    icon: Desktop,
    setup: true
  }
]

/** Where the person is: a page, and its tab when it has them. */
interface Place {
  readonly page: PageId
  readonly tab?: Tab
}

export function SettingsScreen(props: SettingsScreenProps & { readonly start?: PageId }) {
  // The pages opened over the list, the one showing last. Back closes it; from the list, it leaves.
  const [trail, setTrail] = useState<readonly Place[]>(() =>
    returningToLanguageSetting()
      ? [{ page: 'general' }]
      : props.start
        ? [{ page: props.start }]
        : props.setupOnly
          ? [{ page: 'desktop' }]
          : []
  )
  useEffect(() => returnedToLanguageSetting(), [])
  const place = trail.at(-1)
  const page = PAGES.find((item) => item.id === place?.page)
  const open = (next: Place) => setTrail((was) => [...was, next])
  if (!place || !page) {
    return (
      <Screen title="Settings" onBack={props.onBack}>
        <SettingsList
          pages={props.setupOnly ? PAGES.filter((item) => item.setup) : PAGES}
          onOpen={(id) => open({ page: id })}
        />
      </Screen>
    )
  }
  return (
    // Pairing is the first thing a new person sees, so that page carries the product's name.
    <Screen
      key={page.id}
      title={props.setupOnly && page.id === 'desktop' ? 'Off Grid AI Pro' : page.label}
      onBack={() => setTrail((was) => was.slice(0, -1))}
    >
      {page.tabs ? (
        <TabbedPage
          tabs={page.tabs}
          label={page.label}
          tab={place.tab ?? page.tabs[0]!.id}
          onTab={(tab) => setTrail((was) => [...was.slice(0, -1), { page: page.id, tab }])}
        />
      ) : (
        <div className="px-3 pb-6">
          {page.id === 'general' && <GeneralSettings {...props} />}
          {page.id === 'features' && <FeatureSettings {...props} />}
          {page.id === 'desktop' && (
            <>
              <DesktopSettings
                prefs={props.prefs}
                onPrefs={props.onPrefs}
                onOpenTab={(tab) => open({ page: 'work', tab })}
              />
              <DesktopAddress {...props} />
            </>
          )}
        </div>
      )}
    </Screen>
  )
}

function SettingsList(props: { pages: readonly Page[]; onOpen: (id: PageId) => void }) {
  return (
    <Group className="px-3 pb-6">
      <ul>
        {props.pages.map((page) => (
          <li key={page.id}>
            <motion.button
              type="button"
              whileTap={TAP}
              onClick={() => props.onOpen(page.id)}
              className="group flex w-full items-center gap-3 border-b border-border/70 py-3 text-left"
            >
              <page.icon
                size={18}
                aria-hidden="true"
                className="shrink-0 text-text-muted transition-colors duration-300 group-hover:text-text"
              />
              <span className="min-w-0 flex-1">
                <span className="block text-h3 text-text-secondary transition-colors duration-300 group-hover:text-text">
                  {page.label}
                </span>
                <span className="block text-meta leading-snug text-text-muted">{page.hint}</span>
              </span>
              <CaretRight size={14} aria-hidden="true" className="shrink-0 text-text-muted" />
            </motion.button>
          </li>
        ))}
      </ul>
    </Group>
  )
}

function TabbedPage(props: {
  tabs: readonly { id: Tab; label: string }[]
  label: string
  tab: Tab
  onTab: (tab: Tab) => void
}) {
  const tabsId = useId()
  const { tab } = props
  return (
    <>
      <StickyBar className="og-settings-tabs px-3 py-2">
        <PillTabs
          label={props.label}
          idBase={tabsId}
          tabs={props.tabs}
          value={tab}
          onChange={props.onTab}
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
      </TabPanel>
    </>
  )
}

function VoiceSettings() {
  const [voices, setVoices] = useState<string[] | null>(null)
  useEffect(() => {
    void rpc<VoicesResult>({ type: 'voices' }).then((r) => setVoices(r?.ok ? r.value : []))
  }, [])
  return <DesktopVoiceSettings voices={voices} />
}
