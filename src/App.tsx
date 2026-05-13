import { useEffect } from 'react'
import './index.css'
import { MainCanvas } from './components/canvas/MainCanvas'
import { SurveyPanel } from './components/surveys/SurveyPanel'
import { StationC2cPopover } from './components/ui/StationC2cPopover'
import { NeraVoiceAssistant } from './components/nera/NeraVoiceAssistant'
import { CommandPalette } from './components/nera/CommandPalette'
import { HandGesturePilot } from './components/gesture/HandGesturePilot'
import { useTrajectoryStore } from './state/trajectoryStore'

function ThemeRoot({ children }: { children: React.ReactNode }) {
  const darkMode = useTrajectoryStore((s) => s.darkMode)
  useEffect(() => {
    document.documentElement.dataset.theme = darkMode ? 'dark' : 'light'
  }, [darkMode])
  return <>{children}</>
}

function App() {
  const sidebarOpen = useTrajectoryStore((s) => s.sidebarOpen)
  const toggleSidebar = useTrajectoryStore((s) => s.toggleSidebar)

  return (
    <ThemeRoot>
      <div className="app-root">
        <div className={`panel-rail ${sidebarOpen ? 'is-open' : 'is-collapsed'}`}>
          <SurveyPanel />
        </div>
        <button
          type="button"
          className="sidebar-tab"
          aria-expanded={sidebarOpen}
          aria-controls="survey-panel"
          title={sidebarOpen ? 'Hide data panel' : 'Show data panel'}
          onClick={() => toggleSidebar()}
        >
          <span className="sidebar-tab-glow" aria-hidden />
          <span className="sidebar-tab-icon">{sidebarOpen ? '◀' : '▶'}</span>
          <span className="sidebar-tab-text">Data</span>
        </button>
        <div className="viewport">
          <div className="viewport-hint" aria-hidden="true">
            <span>
              <kbd className="kbd">Ctrl K</kbd> commands · <kbd className="kbd">↓</kbd> <kbd className="kbd">↑</kbd>{' '}
              stations · <kbd className="kbd">Home</kbd> <kbd className="kbd">End</kbd> · click orb AR ·{' '}
              <kbd className="kbd">Esc</kbd> · Nera voice
            </span>
          </div>
          <MainCanvas />
          <StationC2cPopover />
          <NeraVoiceAssistant />
          <CommandPalette />
          <HandGesturePilot />
        </div>
      </div>
    </ThemeRoot>
  )
}

export default App
