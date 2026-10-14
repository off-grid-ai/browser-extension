// Settings remain available while Desktop is offline. Panel owns polling and recovery.

import { useState } from 'react'
import type { Prefs } from '@shared/prefs/prefs'
import { gatewayHost } from '@shared/gateway/endpoint'
import { DesktopOffline } from './DesktopOffline'
import { SettingsScreen } from './SettingsScreen'

export function OfflinePanel(props: {
  readonly prefs: Prefs
  readonly onPrefs: (change: Partial<Prefs>) => void
  readonly onRetry: () => void
}) {
  const [settings, setSettings] = useState(false)
  return settings ? (
    <SettingsScreen
      setupOnly
      onBack={() => setSettings(false)}
      prefs={props.prefs}
      onPrefs={props.onPrefs}
      chatCount={0}
    />
  ) : (
    <DesktopOffline
      host={gatewayHost(props.prefs.desktopAddress)}
      onRetry={props.onRetry}
      onSettings={() => setSettings(true)}
    />
  )
}
