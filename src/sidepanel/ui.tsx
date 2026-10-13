// Small shared controls for the panel's secondary screens (Models, Settings, Vault).
//
// Drop-in from the Off Grid component library (`@offgrid/operator-ui/extension/ui`): same
// exports, props, roles and labels. Only the extension wiring stays here: every Screen carries
// PanelNav, which reads the panel's navigation context and closes the panel.

import type { ReactNode } from 'react'
import { Screen as LibraryScreen } from '@offgrid/operator-ui/extension/ui'
import { PanelNav } from './PanelNav'

export {
  Row,
  SectionLabel,
  Select,
  Slider,
  Spinner,
  Toggle
} from '@offgrid/operator-ui/extension/ui'
export { PillTabs, TabPanel } from './PillTabs'

export function Screen(props: {
  readonly title: string
  readonly onBack: () => void
  readonly children: ReactNode
  readonly actions?: ReactNode
}) {
  return <LibraryScreen {...props} nav={<PanelNav />} />
}
