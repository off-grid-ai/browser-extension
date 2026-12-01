// Side panel entry — mounts React. No logic; excluded from coverage.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { AliveProvider, LivingField } from '@offgrid/operator-ui/operator/alive'
import { Panel } from './Panel'
import { applyTheme } from '@/ui/applyTheme'
import { applyLanguage } from '@/ui/applyLanguage'
import { LanguageRoot } from '@/ui/LanguageRoot'
import './index.css'

applyTheme()

const root = document.getElementById('root')
if (root) {
  // The first paint is already in the app language.
  void applyLanguage().then(() =>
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
  )
}
