import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { TeamsSidePanel } from './modules/teamsSidePanel/TeamsSidePanel.jsx'

const isTeamsSidePanel =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('teamsSidePanel') === '1'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {isTeamsSidePanel ? <TeamsSidePanel /> : <App />}
  </StrictMode>,
)
