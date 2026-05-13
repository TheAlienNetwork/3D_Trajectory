import { useTrajectoryStore } from '../../state/trajectoryStore'

function fmtM(n: number) {
  return Number.isFinite(n) ? `${n.toFixed(2)} m` : '—'
}

/** HTML overlay: survey station + C2C vs the other well (after clicking a station orb). */
export function StationC2cPopover() {
  const d = useTrajectoryStore((s) => s.stationC2cPopover)
  const clear = useTrajectoryStore((s) => s.clearStationC2cPopover)
  if (!d) return null

  return (
    <div className="station-c2c-popover" role="dialog" aria-labelledby="station-c2c-title">
      <button type="button" className="station-c2c-popover__close" aria-label="Close" onClick={() => clear()}>
        ×
      </button>
      <h3 id="station-c2c-title" className="station-c2c-popover__title">
        {d.thisWellName}
      </h3>
      <p className="station-c2c-popover__vs">
        Station clearance vs <strong>{d.otherWellName}</strong>
      </p>
      <dl className="station-c2c-popover__dl">
        <div>
          <dt>MD</dt>
          <dd>{d.md.toFixed(0)} m</dd>
        </div>
        <div>
          <dt>Inclination</dt>
          <dd>{d.inc.toFixed(2)}°</dd>
        </div>
        <div>
          <dt>Azimuth</dt>
          <dd>{d.azi.toFixed(2)}°</dd>
        </div>
        <div>
          <dt>C2C 3D distance</dt>
          <dd>{fmtM(d.c2cM)}</dd>
        </div>
        <div>
          <dt>Required separation</dt>
          <dd className="mono">{fmtM(d.requiredSeparationM)}</dd>
        </div>
        <div>
          <dt>Clearance margin</dt>
          <dd className="mono">{fmtM(d.clearanceMarginM)}</dd>
        </div>
        <div>
          <dt>Safety factor f</dt>
          <dd className="mono">{d.c2cFactor.toFixed(2)}</dd>
        </div>
      </dl>
      <p className="station-c2c-popover__hint">f × (r_main + r_offset) vs min center-to-center distance at this station.</p>
    </div>
  )
}
