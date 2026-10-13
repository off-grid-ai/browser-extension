// Side panel entry — mounts React. No logic; excluded from coverage.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { AliveProvider } from '@offgrid/operator-ui/operator/alive'
import { Panel } from './Panel'
import { applyTheme } from '@/ui/applyTheme'
import './index.css'

applyTheme()

const root = document.getElementById('root')
if (root) {
  createRoot(root).render(
    <StrictMode>
      <AliveProvider>
        <Panel />
      </AliveProvider>
    </StrictMode>
  )
}
