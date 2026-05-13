import { useCallback, useEffect, useState } from 'react'
import { useTrajectoryStore } from '../../state/trajectoryStore'

export function CommandPalette() {
  const [open, setOpen] = useState(false)

  const focusFirstStation = useTrajectoryStore((s) => s.focusFirstStation)
  const focusLastStation = useTrajectoryStore((s) => s.focusLastStation)
  const focusNextStation = useTrajectoryStore((s) => s.focusNextStation)
  const focusPrevStation = useTrajectoryStore((s) => s.focusPrevStation)
  const toggleSidebar = useTrajectoryStore((s) => s.toggleSidebar)
  const toggleDarkMode = useTrajectoryStore((s) => s.toggleDarkMode)
  const toggleVizCinematicFx = useTrajectoryStore((s) => s.toggleVizCinematicFx)
  const closeStationArInspect = useTrajectoryStore((s) => s.closeStationArInspect)
  const dismissOffsetWellInspect = useTrajectoryStore((s) => s.dismissOffsetWellInspect)

  const run = useCallback(
    (fn: () => void) => {
      fn()
      setOpen(false)
    },
    [setOpen],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen((o) => !o)
      }
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (!open) return null

  return (
    <div className="command-palette-backdrop" role="presentation" onClick={() => setOpen(false)}>
      <div
        className="command-palette"
        role="dialog"
        aria-label="Command palette"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="command-palette-head">
          <strong>Commands</strong>
          <span className="command-palette-kbd">Ctrl K</span>
        </header>
        <div className="command-palette-list">
          <button type="button" className="command-palette-item" onClick={() => run(focusNextStation)}>
            Next survey station
          </button>
          <button type="button" className="command-palette-item" onClick={() => run(focusPrevStation)}>
            Previous survey station
          </button>
          <button type="button" className="command-palette-item" onClick={() => run(focusFirstStation)}>
            First station
          </button>
          <button type="button" className="command-palette-item" onClick={() => run(focusLastStation)}>
            Last station
          </button>
          <button
            type="button"
            className="command-palette-item"
            onClick={() => {
              closeStationArInspect()
              dismissOffsetWellInspect()
              setOpen(false)
            }}
          >
            Close inspect / offset view
          </button>
          <button type="button" className="command-palette-item" onClick={() => run(toggleSidebar)}>
            Toggle data panel
          </button>
          <button type="button" className="command-palette-item" onClick={() => run(toggleDarkMode)}>
            Toggle dark mode
          </button>
          <button type="button" className="command-palette-item" onClick={() => run(toggleVizCinematicFx)}>
            Toggle cinematic FX
          </button>
        </div>
        <p className="command-palette-foot">Esc to close · use voice assistant Nera for natural language</p>
      </div>
    </div>
  )
}
