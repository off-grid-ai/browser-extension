// Side panel entry — mounts React. No logic; excluded from coverage.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { AliveProvider, LivingField } from '@offgrid/operator-ui/operator/alive'
import { Panel } from './Panel'
import { applyTheme } from '@/ui/applyTheme'
import { applyPanelLanguage } from './app-language'
import { LanguageRoot, savedLanguage } from './LanguageRoot'
import './index.css'

applyTheme()
// The language's catalog is on before the first frame, so the panel never draws in English first.
await applyPanelLanguage(await savedLanguage())

const root = document.getElementById('root')
if (root) {
  createRoot(root).render(
    <StrictMode>
      <AliveProvider>
        {/* The panel's breathing background; content scripts never mount this entry. */}
        <LivingField />
        <LanguageRoot>
          <Panel />
        </LanguageRoot>
      </AliveProvider>
    </StrictMode>
  )
}
