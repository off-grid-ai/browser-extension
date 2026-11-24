// The translation preview: the real side panel in a plain browser, for the translate editor
// (translate.getoffgridai.co). UI only: webextension-polyfill is stood in for by browser-stub.ts
// (vite.preview.config.ts), so nothing reaches a tab, the background worker or the desktop app.
//
//   preview.html?lang=de   the panel in German (catalogs/<code>/{common,extension}.json beside this page)
//
// The editor (the parent frame) sends { type: 'offgrid-i18n', locale, strings }; the panel redraws.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { AliveProvider, LivingField } from '@offgrid/operator-ui/operator/alive'
import { applyTheme } from '@/ui/applyTheme'
import { Preview } from './Preview'
import '../sidepanel/index.css'

applyTheme()

const root = document.getElementById('root')
if (root) {
  createRoot(root).render(
    <StrictMode>
      <AliveProvider>
        <LivingField />
        <Preview />
      </AliveProvider>
    </StrictMode>
  )
}
