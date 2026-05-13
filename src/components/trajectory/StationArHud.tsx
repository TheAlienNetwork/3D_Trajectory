import type { SurveyStation } from '../../domain/surveyTypes'

export type StationArHudProps = {
  index: number
  total: number
  station: SurveyStation
  cumulativeMd: number
  eastM: number
  northM: number
  tvdM: number
  darkMode: boolean
  onClose: () => void
}

/** Futuristic AR-style readout (rendered inside drei `<Html>`). */
export function StationArHud({
  index,
  total,
  station,
  cumulativeMd,
  eastM,
  northM,
  tvdM,
  darkMode,
  onClose,
}: StationArHudProps) {
  const pad = (n: number, w: number) => n.toFixed(0).padStart(w, '0')
  const nodeId = pad(index + 1, 2)

  return (
    <div
      className={`station-ar-hud station-ar-hud-v2 ${darkMode ? 'station-ar-hud--dark' : 'station-ar-hud--light'}`}
      role="dialog"
      aria-label="Station augmented readout"
    >
      <div className="station-ar-hud-scan" aria-hidden />
      <div className="station-ar-hud-corner station-ar-hud-corner--tl" aria-hidden />
      <div className="station-ar-hud-corner station-ar-hud-corner--tr" aria-hidden />
      <div className="station-ar-hud-corner station-ar-hud-corner--bl" aria-hidden />
      <div className="station-ar-hud-corner station-ar-hud-corner--br" aria-hidden />

      <header className="station-ar-hud-header">
        <div className="station-ar-hud-title">
          <span className="station-ar-hud-kicker">SURVEY NODE</span>
          <span className="station-ar-hud-node">#{nodeId}</span>
          <span className="station-ar-hud-of"> / {total}</span>
        </div>
        <button type="button" className="station-ar-hud-dismiss" onClick={onClose} title="Close (Esc)">
          <span className="station-ar-hud-dismiss-x">×</span>
          <span className="station-ar-hud-dismiss-lbl">DISMISS</span>
        </button>
      </header>

      <div className="station-ar-hud-body">
        <div className="station-ar-hud-row station-ar-hud-row--hero">
          <span className="station-ar-hud-label">MEASURED DEPTH</span>
          <span className="station-ar-hud-value station-ar-hud-value--lg">{station.md.toFixed(1)}</span>
          <span className="station-ar-hud-unit">m MD</span>
        </div>

        <div className="station-ar-hud-grid">
          <div className="station-ar-hud-cell">
            <span className="station-ar-hud-label">INCLINATION</span>
            <span className="station-ar-hud-value">{station.inc.toFixed(2)}°</span>
          </div>
          <div className="station-ar-hud-cell">
            <span className="station-ar-hud-label">AZIMUTH</span>
            <span className="station-ar-hud-value">{station.azi.toFixed(2)}°</span>
          </div>
          <div className="station-ar-hud-cell">
            <span className="station-ar-hud-label">TRUE VERT DEPTH</span>
            <span className="station-ar-hud-value">{tvdM.toFixed(1)} m</span>
          </div>
          <div className="station-ar-hud-cell">
            <span className="station-ar-hud-label">CUMUL. MD (PATH)</span>
            <span className="station-ar-hud-value">{cumulativeMd.toFixed(1)} m</span>
          </div>
          <div className="station-ar-hud-cell">
            <span className="station-ar-hud-label">EAST (X)</span>
            <span className="station-ar-hud-value">{eastM.toFixed(1)} m</span>
          </div>
          <div className="station-ar-hud-cell">
            <span className="station-ar-hud-label">NORTH (Z)</span>
            <span className="station-ar-hud-value">{northM.toFixed(1)} m</span>
          </div>
        </div>

        <div className="station-ar-hud-footer">
          <span className="station-ar-hud-pill">LIVE SPLINE LOCK</span>
          <span className="station-ar-hud-pill station-ar-hud-pill--dim">WGS84 · MIN. CURVATURE</span>
        </div>
      </div>
    </div>
  )
}
