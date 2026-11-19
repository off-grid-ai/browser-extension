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

// The language's catalog is on before the first frame, so the panel never draws in English first. A
// function, not a top-level await: the build targets browsers without it (chrome87, firefox78).
async function mount(root: HTMLElement): Promise<void> {
  await applyPanelLanguage(await savedLanguage())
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

const root = document.getElementById('root')
if (root) {
  void mount(root)
}
