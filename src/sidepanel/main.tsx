// Side panel entry — mounts React. No logic; excluded from coverage.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Panel } from './Panel'
import './index.css'

const root = document.getElementById('root')
if (root) {
  createRoot(root).render(
    <StrictMode>
      <Panel />
    </StrictMode>
  )
}
