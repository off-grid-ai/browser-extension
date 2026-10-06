// The full-panel screens that cover the chat: vault, models, settings.

import type { CatalogKind } from '@shared/capabilities'
import type { PanelRoute } from '@shared/inline/panel-route'
import type { Prefs } from '@shared/prefs/prefs'
import { ModelsScreen } from './ModelsScreen'
import { SettingsScreen } from './SettingsScreen'
import { VaultScreen } from './vault/VaultScreen'

export type View = 'chat' | 'models' | 'settings' | 'vault'

/** The full-panel screens over the chat: vault, models, settings. */
export function Overlay(props: {
  view: View
  onBack: () => void
  vaultSearch: PanelRoute | null
  modelsTab: CatalogKind
  onModelsChanged: () => void
  prefs: Prefs
  onPrefs: (change: Partial<Prefs>) => void
  chat: { library: { chats: readonly unknown[] }; deleteAllChats: () => void }
}) {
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
          onDeleteAllChats={props.chat.deleteAllChats}
        />
      )
    default:
      return null
  }
}
