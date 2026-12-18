// The full-panel screens that cover the chat: vault, models, settings, writing.
//
// Each screen pushes in from the right (the library Screen's own entrance) and, on Back or when
// another screen replaces it, slides back out the way it came instead of vanishing.

import { AnimatePresence, motion } from 'motion/react'
import type { CatalogKind } from '@shared/capabilities'
import type { PanelRoute } from '@shared/inline/panel-route'
import type { Prefs } from '@shared/prefs/prefs'
import { ModelsScreen } from './ModelsScreen'
import { SettingsScreen } from './SettingsScreen'
import type { SettingsAt } from './useSettingsOpener'
import { VaultScreen } from './vault/VaultScreen'
import { WritingScreen } from './writing/WritingScreen'
import { EASE } from './chat-motion'

export type View = 'chat' | 'models' | 'settings' | 'vault' | 'writing'

type OverlayProps = {
  view: View
  onBack: () => void
  /** The last screen note the worker left: a vault search or a writing review. */
  route: PanelRoute | null
  /** When Writing was last opened from the nav: newer than the route, it starts fresh. */
  writingAt: number
  settingsAt: SettingsAt
  modelsTab: CatalogKind
  onModelsChanged: () => void
  prefs: Prefs
  onPrefs: (change: Partial<Prefs>) => void
  chat: { library: { chats: readonly unknown[] }; clearCache: () => void }
}

/** The full-panel screens over the chat: vault, models, settings, writing. */
export function Overlay(props: OverlayProps) {
  return (
    <AnimatePresence>
      {props.view !== 'chat' && (
        <motion.div
          key={props.view}
          className="absolute inset-0 z-10"
          exit={{ x: 28, opacity: 0 }}
          transition={{ duration: 0.28, ease: EASE }}
        >
          <OverlayScreen {...props} />
        </motion.div>
      )}
    </AnimatePresence>
  )
}

function OverlayScreen(props: OverlayProps) {
  switch (props.view) {
    case 'vault':
      return (
        <VaultScreen
          key={props.route?.at ?? 0}
          initialQuery={props.route?.view === 'vault' ? props.route.query : ''}
          onBack={props.onBack}
        />
      )
    case 'writing':
      return <Writing route={props.route} writingAt={props.writingAt} onBack={props.onBack} />
    case 'models':
      return (
        <ModelsScreen
          initialTab={props.modelsTab}
          onBack={props.onBack}
          onChanged={props.onModelsChanged}
        />
      )
    case 'settings':
      return (
        <SettingsScreen
          key={props.settingsAt.at}
          {...(props.settingsAt.page ? { start: props.settingsAt.page } : {})}
          onBack={props.onBack}
          prefs={props.prefs}
          onPrefs={props.onPrefs}
          chatCount={props.chat.library.chats.length}
          onClearCache={props.chat.clearCache}
        />
      )
    default:
      return null
  }
}

/** The page's note when it is newer than the nav press; a fresh screen otherwise. */
function Writing(props: { route: PanelRoute | null; writingAt: number; onBack: () => void }) {
  const note =
    props.route?.view === 'writing' && props.route.at > props.writingAt ? props.route : null
  return (
    <WritingScreen
      key={note ? note.at : `nav:${props.writingAt}`}
      route={note}
      onBack={props.onBack}
    />
  )
}
