// The full-panel screens that cover the chat: vault, models, settings.
//
// Each screen pushes in from the right (the library Screen's own entrance) and, on Back or when
// another screen replaces it, slides back out the way it came instead of vanishing.

import { AnimatePresence, motion } from 'motion/react'
import type { CatalogKind } from '@shared/capabilities'
import type { PanelRoute } from '@shared/inline/panel-route'
import type { Prefs } from '@shared/prefs/prefs'
import { ModelsScreen } from './ModelsScreen'
import { SettingsScreen } from './SettingsScreen'
import { VaultScreen } from './vault/VaultScreen'
import { EASE } from './chat-motion'

export type View = 'chat' | 'models' | 'settings' | 'vault'

type OverlayProps = {
  view: View
  onBack: () => void
  vaultSearch: PanelRoute | null
  modelsTab: CatalogKind
  onModelsChanged: () => void
  prefs: Prefs
  onPrefs: (change: Partial<Prefs>) => void
  chat: { library: { chats: readonly unknown[] }; clearCache: () => void }
}

/** The full-panel screens over the chat: vault, models, settings. */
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
          key={props.vaultSearch?.at ?? 0}
          initialQuery={props.vaultSearch?.query ?? ''}
          onBack={props.onBack}
        />
      )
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
