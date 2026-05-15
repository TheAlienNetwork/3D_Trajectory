import { useCallback, useMemo, useState } from 'react'
import Papa from 'papaparse'
import { useTrajectoryStore } from '../../state/trajectoryStore'
import type { SurveyStation } from '../../domain/surveyTypes'
import { GroundBboxReadout } from '../surface/StitchedGround'

function guessColumn(headers: string[], patterns: string[]): number {
  const h = headers.map((x) => x.trim().toLowerCase())
  for (let i = 0; i < h.length; i++) {
    for (const p of patterns) {
      if (h[i].includes(p) || p.includes(h[i])) return i
    }
  }
  return -1
}

function parseNumber(v: string): number {
  const n = Number(String(v).replace(/,/g, '').trim())
  return Number.isFinite(n) ? n : Number.NaN
}

export function SurveyPanel() {
  const mainSurvey = useTrajectoryStore((s) => s.mainSurvey)
  const offsetSurvey = useTrajectoryStore((s) => s.offsetSurvey)
  const siteName = useTrajectoryStore((s) => s.siteName)
  const mainWellName = useTrajectoryStore((s) => s.mainWellName)
  const offsetWellName = useTrajectoryStore((s) => s.offsetWellName)
  const lat = useTrajectoryStore((s) => s.lat)
  const lon = useTrajectoryStore((s) => s.lon)
  const tileZoom = useTrajectoryStore((s) => s.tileZoom)
  const tileGrid = useTrajectoryStore((s) => s.tileGrid)
  const showAnticollision = useTrajectoryStore((s) => s.showAnticollision)
  const ellipsoidEveryN = useTrajectoryStore((s) => s.ellipsoidEveryN)
  const sigmaEastM = useTrajectoryStore((s) => s.sigmaEastM)
  const sigmaNorthM = useTrajectoryStore((s) => s.sigmaNorthM)
  const sigmaDownM = useTrajectoryStore((s) => s.sigmaDownM)
  const c2cSeparationFactor = useTrajectoryStore((s) => s.c2cSeparationFactor)
  const mainWellboreRadiusM = useTrajectoryStore((s) => s.mainWellboreRadiusM)
  const offsetWellboreRadiusM = useTrajectoryStore((s) => s.offsetWellboreRadiusM)
  const offsetSurfaceEastM = useTrajectoryStore((s) => s.offsetSurfaceEastM)
  const offsetSurfaceNorthM = useTrajectoryStore((s) => s.offsetSurfaceNorthM)
  const cameraFollowWell = useTrajectoryStore((s) => s.cameraFollowWell)
  const offsetTrajectory = useTrajectoryStore((s) => s.offsetTrajectory)
  const setMainSurvey = useTrajectoryStore((s) => s.setMainSurvey)
  const setOffsetSurvey = useTrajectoryStore((s) => s.setOffsetSurvey)
  const updateMainRow = useTrajectoryStore((s) => s.updateMainRow)
  const addMainRow = useTrajectoryStore((s) => s.addMainRow)
  const removeMainRow = useTrajectoryStore((s) => s.removeMainRow)
  const updateOffsetRow = useTrajectoryStore((s) => s.updateOffsetRow)
  const addOffsetRow = useTrajectoryStore((s) => s.addOffsetRow)
  const removeOffsetRow = useTrajectoryStore((s) => s.removeOffsetRow)
  const setRigFile = useTrajectoryStore((s) => s.setRigFile)
  const setSite = useTrajectoryStore((s) => s.setSite)
  const surfaceMapOpacity = useTrajectoryStore((s) => s.surfaceMapOpacity)
  const setSurfaceMapOpacity = useTrajectoryStore((s) => s.setSurfaceMapOpacity)
  const showSubsurfaceDirt = useTrajectoryStore((s) => s.showSubsurfaceDirt)
  const setShowSubsurfaceDirt = useTrajectoryStore((s) => s.setShowSubsurfaceDirt)
  const setAnticollision = useTrajectoryStore((s) => s.setAnticollision)
  const setOffsetSurface = useTrajectoryStore((s) => s.setOffsetSurface)
  const drillStringAlongHole = useTrajectoryStore((s) => s.drillStringAlongHole)
  const setDrillStringAlongHole = useTrajectoryStore((s) => s.setDrillStringAlongHole)
  const vizCinematicFx = useTrajectoryStore((s) => s.vizCinematicFx)
  const toggleVizCinematicFx = useTrajectoryStore((s) => s.toggleVizCinematicFx)
  const vizDrillRunActive = useTrajectoryStore((s) => s.vizDrillRunActive)
  const setVizDrillRunActive = useTrajectoryStore((s) => s.setVizDrillRunActive)
  const vizDrillRunSpeed = useTrajectoryStore((s) => s.vizDrillRunSpeed)
  const setVizDrillRunSpeed = useTrajectoryStore((s) => s.setVizDrillRunSpeed)
  const vizProceduralDrillMotion = useTrajectoryStore((s) => s.vizProceduralDrillMotion)
  const setVizProceduralDrillMotion = useTrajectoryStore((s) => s.setVizProceduralDrillMotion)
  const darkMode = useTrajectoryStore((s) => s.darkMode)
  const toggleDarkMode = useTrajectoryStore((s) => s.toggleDarkMode)
  const mainTrajectory = useTrajectoryStore((s) => s.mainTrajectory)
  const focusedStationIndex = useTrajectoryStore((s) => s.focusedStationIndex)
  const focusNextStation = useTrajectoryStore((s) => s.focusNextStation)
  const focusPrevStation = useTrajectoryStore((s) => s.focusPrevStation)
  const focusFirstStation = useTrajectoryStore((s) => s.focusFirstStation)
  const focusLastStation = useTrajectoryStore((s) => s.focusLastStation)

  const [csvMsg, setCsvMsg] = useState('')
  const [surveyStationTab, setSurveyStationTab] = useState<'main' | 'offset'>('main')
  /** Nested under Main bore: survey table vs main-hole drill window control. */
  const [mainBoreSubTab, setMainBoreSubTab] = useState<'stations' | 'drill'>('stations')

  const tourLabel = useMemo(() => {
    const tr = cameraFollowWell === 'offset' ? offsetTrajectory : mainTrajectory
    const survey = cameraFollowWell === 'offset' ? offsetSurvey : mainSurvey
    if (!tr?.points.length) return 'No trajectory to tour.'
    const sorted = [...survey].sort((a, b) => a.md - b.md)
    const i = Math.min(focusedStationIndex, tr.points.length - 1)
    const st = sorted[i]
    const md = tr.cumulativeMd[i]
    const tag = cameraFollowWell === 'offset' ? 'Offset' : 'Main'
    if (!st) return `${tag}: station ${i + 1} of ${tr.points.length}`
    return `${tag}: station ${i + 1} of ${tr.points.length} · MD ${md?.toFixed(0) ?? '?'} m · Inc ${st.inc.toFixed(1)}° · Azi ${st.azi.toFixed(1)}°`
  }, [cameraFollowWell, mainSurvey, offsetSurvey, mainTrajectory, offsetTrajectory, focusedStationIndex])

  const applyCsv = useCallback(
    (text: string, target: 'main' | 'offset') => {
      const parsed = Papa.parse<string[]>(text, { skipEmptyLines: true })
      const rows = parsed.data
      if (rows.length < 2) {
        setCsvMsg('CSV needs a header row and at least one data row.')
        return
      }
      const headers = rows[0].map((c: string) => String(c))
      const iMd = guessColumn(headers, ['md', 'meas', 'depth', 'dept'])
      const iInc = guessColumn(headers, ['inc', 'incl'])
      const iAzi = guessColumn(headers, ['azi', 'azimuth', 'dir'])
      if (iMd < 0 || iInc < 0 || iAzi < 0) {
        setCsvMsg(
          `Could not guess columns from: ${headers.join(', ')}. Need MD, Inc, Azi (case-insensitive names).`,
        )
        return
      }
      const out: SurveyStation[] = []
      for (let r = 1; r < rows.length; r++) {
        const line = rows[r]
        if (!line || line.length === 0) continue
        const md = parseNumber(line[iMd] ?? '')
        const inc = parseNumber(line[iInc] ?? '')
        const azi = parseNumber(line[iAzi] ?? '')
        if (!Number.isFinite(md) || !Number.isFinite(inc) || !Number.isFinite(azi)) continue
        out.push({ md, inc, azi })
      }
      if (out.length === 0) {
        setCsvMsg('No numeric survey rows parsed.')
        return
      }
      out.sort((a, b) => a.md - b.md)
      if (target === 'main') setMainSurvey(out)
      else setOffsetSurvey(out)
      setCsvMsg(`Imported ${out.length} stations (${target}).`)
    },
    [setMainSurvey, setOffsetSurvey],
  )

  const onFile = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>, target: 'main' | 'offset') => {
      const f = e.target.files?.[0]
      if (!f) return
      f.text().then((t) => applyCsv(t, target))
      e.target.value = ''
    },
    [applyCsv],
  )

  const onRigPick = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const f = e.target.files?.[0]
      if (!f) return
      const lower = f.name.toLowerCase()
      const url = URL.createObjectURL(f)
      if (lower.endsWith('.glb') || lower.endsWith('.gltf')) {
        setRigFile(url, 'glb')
      } else if (lower.endsWith('.obj')) {
        setRigFile(url, 'obj')
      } else {
        URL.revokeObjectURL(url)
        setCsvMsg('Rig file must be .glb, .gltf, or .obj')
        return
      }
      setCsvMsg(`Loaded rig: ${f.name}`)
      e.target.value = ''
    },
    [setRigFile],
  )

  const clearRig = useCallback(() => {
    const url = useTrajectoryStore.getState().rigObjectUrl
    if (url) URL.revokeObjectURL(url)
    setRigFile(null, 'none')
  }, [setRigFile])

  const offsetHint = useMemo(() => {
    if (offsetSurvey.length < 2) return 'Add at least two offset stations for anticollision separation.'
    return `${offsetSurvey.length} offset stations · shift East/North below · click orange orbs in 3D for glass “floor” view, then arrows tour the offset path.`
  }, [offsetSurvey.length])

  return (
    <aside id="survey-panel" className="panel">
      <header className="panel-header">
        <h1>3D Trajectory</h1>
        <p className="sub">React Three Fiber · minimum curvature · free satellite tiles</p>
        <div className="theme-row">
          <label>
            <input type="checkbox" checked={darkMode} onChange={() => toggleDarkMode()} />
            <span>Futuristic dark mode</span>
          </label>
          <span className="hint" style={{ margin: 0 }}>
            matches 3D switch
          </span>
        </div>
      </header>

      <section className="section">
        <h2>Site (WGS84)</h2>
        <label className="field">
          <span>Label</span>
          <input
            value={siteName}
            onChange={(e) => setSite({ siteName: e.target.value })}
            placeholder="Pad / well name"
          />
        </label>
        <label className="field">
          <span>Map opacity (see-through)</span>
          <input
            type="range"
            min={0.08}
            max={1}
            step={0.02}
            value={surfaceMapOpacity}
            onChange={(e) => setSurfaceMapOpacity(Number(e.target.value))}
          />
          <span className="mono">{surfaceMapOpacity.toFixed(2)}</span>
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={showSubsurfaceDirt}
            onChange={(e) => setShowSubsurfaceDirt(e.target.checked)}
          />
          Show subsurface dirt volume (large brown prism under wells)
        </label>
        <p className="hint" style={{ marginTop: '0.35rem' }}>
          Hover the map near each surface wellhead (~34 m) to open that well peephole; move away to close.
        </p>
        <div className="row2">
          <label className="field">
            <span>Latitude</span>
            <input
              type="number"
              step="0.000001"
              value={lat}
              onChange={(e) => setSite({ lat: Number(e.target.value) })}
            />
          </label>
          <label className="field">
            <span>Longitude</span>
            <input
              type="number"
              step="0.000001"
              value={lon}
              onChange={(e) => setSite({ lon: Number(e.target.value) })}
            />
          </label>
        </div>
        <div className="row2">
          <label className="field">
            <span>Tile zoom</span>
            <input
              type="number"
              min={10}
              max={21}
              value={tileZoom}
              onChange={(e) => setSite({ tileZoom: Math.round(Number(e.target.value)) })}
            />
          </label>
          <label className="field">
            <span>Tile grid (odd)</span>
            <input
              type="number"
              min={1}
              max={13}
              value={tileGrid}
              onChange={(e) => setSite({ tileGrid: Math.round(Number(e.target.value)) })}
            />
          </label>
        </div>
        <GroundBboxReadout />
        <p className="attrib">
          Imagery: Esri World Imagery via public tiles —{' '}
          <a href="https://www.esri.com/" target="_blank" rel="noreferrer">
            attribution required
          </a>
          . Vite <code>dev</code> and <code>preview</code> proxy <code>/tiles</code> so stitched fetches stay same-origin (Esri direct URLs often fail CORS in the browser).
        </p>
      </section>

      <section className="section survey-stations-section" aria-label="Survey stations">
        <h2>Survey stations</h2>
        <div className="survey-station-tabs" role="tablist" aria-label="Well survey source">
          <button
            type="button"
            role="tab"
            className="survey-station-tab"
            aria-selected={surveyStationTab === 'main'}
            id="survey-tab-main"
            onClick={() => {
              setSurveyStationTab('main')
              setMainBoreSubTab('stations')
            }}
          >
            Main bore
          </button>
          <button
            type="button"
            role="tab"
            className="survey-station-tab"
            aria-selected={surveyStationTab === 'offset'}
            id="survey-tab-offset"
            onClick={() => setSurveyStationTab('offset')}
          >
            Offset well
          </button>
        </div>

        {surveyStationTab === 'main' && (
          <div className="survey-station-panel" role="tabpanel" aria-labelledby="survey-tab-main">
            <div
              className="survey-station-tabs survey-station-tabs--nested"
              role="tablist"
              aria-label="Main bore"
            >
              <button
                type="button"
                role="tab"
                className="survey-station-tab"
                aria-selected={mainBoreSubTab === 'stations'}
                id="survey-main-sub-stations"
                onClick={() => setMainBoreSubTab('stations')}
              >
                Stations
              </button>
              <button
                type="button"
                role="tab"
                className="survey-station-tab"
                aria-selected={mainBoreSubTab === 'drill'}
                id="survey-main-sub-drill"
                onClick={() => setMainBoreSubTab('drill')}
              >
                Drill string
              </button>
            </div>

            {mainBoreSubTab === 'stations' && (
              <div className="survey-station-subpanel" role="tabpanel" aria-labelledby="survey-main-sub-stations">
                <label className="field">
                  <span>Main well name</span>
                  <input
                    value={mainWellName}
                    onChange={(e) => setSite({ mainWellName: e.target.value })}
                    placeholder="Main bore"
                  />
                </label>
                <div className="btn-row">
                  <label className="btn">
                    Import CSV
                    <input type="file" accept=".csv,.txt" className="hidden" onChange={(e) => onFile(e, 'main')} />
                  </label>
                  <button type="button" onClick={addMainRow}>
                    Add row
                  </button>
                </div>
                <div className="table-wrap">
                  <table className="survey-table">
                    <thead>
                      <tr>
                        <th>MD</th>
                        <th>Inc°</th>
                        <th>Azi°</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {mainSurvey.map((row, idx) => (
                        <tr key={`m-${idx}-${row.md}`}>
                          <td>
                            <input
                              className="cell"
                              type="number"
                              value={row.md}
                              onChange={(e) => updateMainRow(idx, { md: Number(e.target.value) })}
                            />
                          </td>
                          <td>
                            <input
                              className="cell"
                              type="number"
                              value={row.inc}
                              onChange={(e) => updateMainRow(idx, { inc: Number(e.target.value) })}
                            />
                          </td>
                          <td>
                            <input
                              className="cell"
                              type="number"
                              value={row.azi}
                              onChange={(e) => updateMainRow(idx, { azi: Number(e.target.value) })}
                            />
                          </td>
                          <td>
                            <button type="button" className="link" onClick={() => removeMainRow(idx)}>
                              remove
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {mainBoreSubTab === 'drill' && (
              <div className="survey-station-subpanel" role="tabpanel" aria-labelledby="survey-main-sub-drill">
                <p className="hint" style={{ marginTop: 0 }}>
                  Main-hole drill window in 3D (along-hole fraction). Offset well uses the same length when you follow
                  the offset path.
                </p>
                <label className="field">
                  <span>Along-hole fraction (surface → down)</span>
                  <input
                    type="range"
                    min={0.02}
                    max={0.55}
                    step={0.01}
                    value={drillStringAlongHole}
                    onChange={(e) => setDrillStringAlongHole(Number(e.target.value))}
                  />
                  <span className="mono">{drillStringAlongHole.toFixed(2)}</span>
                </label>
              </div>
            )}
          </div>
        )}

        {surveyStationTab === 'offset' && (
          <div className="survey-station-panel" role="tabpanel" aria-labelledby="survey-tab-offset">
            <label className="field">
              <span>Offset well name</span>
              <input
                value={offsetWellName}
                onChange={(e) => setSite({ offsetWellName: e.target.value })}
                placeholder="Offset well"
              />
            </label>
            <p className="hint">{offsetHint}</p>
            <div className="btn-row">
              <label className="btn">
                Import CSV
                <input type="file" accept=".csv,.txt" className="hidden" onChange={(e) => onFile(e, 'offset')} />
              </label>
              <button type="button" onClick={addOffsetRow}>
                Add row
              </button>
            </div>
            <div className="table-wrap">
              <table className="survey-table">
                <thead>
                  <tr>
                    <th>MD</th>
                    <th>Inc°</th>
                    <th>Azi°</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {offsetSurvey.map((row, idx) => (
                    <tr key={`o-${idx}-${row.md}`}>
                      <td>
                        <input
                          className="cell"
                          type="number"
                          value={row.md}
                          onChange={(e) => updateOffsetRow(idx, { md: Number(e.target.value) })}
                        />
                      </td>
                      <td>
                        <input
                          className="cell"
                          type="number"
                          value={row.inc}
                          onChange={(e) => updateOffsetRow(idx, { inc: Number(e.target.value) })}
                        />
                      </td>
                      <td>
                        <input
                          className="cell"
                          type="number"
                          value={row.azi}
                          onChange={(e) => updateOffsetRow(idx, { azi: Number(e.target.value) })}
                        />
                      </td>
                      <td>
                        <button type="button" className="link" onClick={() => removeOffsetRow(idx)}>
                          remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="row2">
              <label className="field">
                <span>Offset East ΔX (m)</span>
                <input
                  type="number"
                  step={1}
                  value={offsetSurfaceEastM}
                  onChange={(e) => setOffsetSurface({ offsetSurfaceEastM: Number(e.target.value) })}
                />
              </label>
              <label className="field">
                <span>Offset North ΔZ (m)</span>
                <input
                  type="number"
                  step={1}
                  value={offsetSurfaceNorthM}
                  onChange={(e) => setOffsetSurface({ offsetSurfaceNorthM: Number(e.target.value) })}
                />
              </label>
            </div>
          </div>
        )}
      </section>

      <section className="section survey-tour-section" aria-label="3D survey tour">
        <p className="hint">
          In the 3D view (not while typing in a field): <kbd className="kbd">↓</kbd> next station,{' '}
          <kbd className="kbd">↑</kbd> previous, <kbd className="kbd">Home</kbd> / <kbd className="kbd">End</kbd>{' '}
          first / last on the <strong>active</strong> well (main vs offset after you click an offset orb). The camera
          eases to each station. Click a main sphere for AR readout; click an offset sphere for glass floor then
          sight downhole. <kbd className="kbd">Esc</kbd> returns to main well.
        </p>
        <p className="tour-readout">{tourLabel}</p>
        <div className="btn-row">
          <button type="button" onClick={focusPrevStation}>
            Prev station
          </button>
          <button type="button" onClick={focusNextStation}>
            Next station
          </button>
          <button type="button" onClick={focusFirstStation}>
            First
          </button>
          <button type="button" onClick={focusLastStation}>
            Last
          </button>
        </div>
      </section>

      <section className="section">
        <h2>Surface rig (OBJ / GLB)</h2>
        <div className="btn-row">
          <label className="btn">
            Load model
            <input type="file" accept=".glb,.gltf,.obj" className="hidden" onChange={onRigPick} />
          </label>
          <button type="button" onClick={clearRig}>
            Clear rig
          </button>
        </div>
      </section>

      <section className="section">
        <h2>Presentation & motion</h2>
        <label className="check">
          <input type="checkbox" checked={vizCinematicFx} onChange={() => toggleVizCinematicFx()} />
          Cinematic post-FX (bloom, vignette, chromatic aberration)
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={vizProceduralDrillMotion}
            onChange={(e) => setVizProceduralDrillMotion(e.target.checked)}
          />
          Drill string corkscrew + RPM shimmer
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={vizDrillRunActive}
            onChange={(e) => setVizDrillRunActive(e.target.checked)}
          />
          Auto-run: slide drill window along hole
        </label>
        <label className="field">
          <span>Run speed</span>
          <input
            type="range"
            min={0.02}
            max={0.18}
            step={0.002}
            value={vizDrillRunSpeed}
            onChange={(e) => setVizDrillRunSpeed(Number(e.target.value))}
          />
          <span className="mono">{vizDrillRunSpeed.toFixed(3)}</span>
        </label>
      </section>

      <section className="section">
        <h2>Anticollision display</h2>
        <label className="check">
          <input
            type="checkbox"
            checked={showAnticollision}
            onChange={(e) => setAnticollision({ showAnticollision: e.target.checked })}
          />
          Show wireframe uncertainty orbs
        </label>
        <label className="field">
          <span>Every Nth station</span>
          <input
            type="number"
            min={1}
            max={20}
            value={ellipsoidEveryN}
            onChange={(e) => setAnticollision({ ellipsoidEveryN: Math.round(Number(e.target.value)) })}
          />
        </label>
        <div className="row2">
          <label className="field">
            <span>σ East (m)</span>
            <input
              type="number"
              min={0.5}
              step={0.5}
              value={sigmaEastM}
              onChange={(e) => setAnticollision({ sigmaEastM: Number(e.target.value) })}
            />
          </label>
          <label className="field">
            <span>σ North (m)</span>
            <input
              type="number"
              min={0.5}
              step={0.5}
              value={sigmaNorthM}
              onChange={(e) => setAnticollision({ sigmaNorthM: Number(e.target.value) })}
            />
          </label>
        </div>
        <label className="field">
          <span>σ TVD / vertical (m)</span>
          <input
            type="number"
            min={0.5}
            step={0.5}
            value={sigmaDownM}
            onChange={(e) => setAnticollision({ sigmaDownM: Number(e.target.value) })}
          />
        </label>
        <div className="row2">
          <label className="field">
            <span>C2C safety factor f</span>
            <input
              type="number"
              min={0.5}
              max={3}
              step={0.05}
              value={c2cSeparationFactor}
              onChange={(e) => setAnticollision({ c2cSeparationFactor: Number(e.target.value) })}
            />
          </label>
          <label className="field">
            <span>Main keep-out r (m)</span>
            <input
              type="number"
              min={0.05}
              step={0.01}
              value={mainWellboreRadiusM}
              onChange={(e) => setAnticollision({ mainWellboreRadiusM: Number(e.target.value) })}
            />
          </label>
        </div>
        <label className="field">
          <span>Offset keep-out r (m)</span>
          <input
            type="number"
            min={0.05}
            step={0.01}
            value={offsetWellboreRadiusM}
            onChange={(e) => setAnticollision({ offsetWellboreRadiusM: Number(e.target.value) })}
          />
        </label>
        <p className="hint" style={{ marginTop: '0.5rem' }}>
          σ ellipsoids scale by f for visualization. Clearance margin = min C2C distance − f×(r_main + r_offset).
        </p>
      </section>

      {csvMsg && <p className="msg">{csvMsg}</p>}

      <footer className="footer">
        <div id="separation-readout" className="readout-strong">
          Computing separation…
        </div>
        <p className="coords">
          Scene: X East, Y up, Z North · TVD down · tie-in at origin · minimum curvature between stations
        </p>
      </footer>
    </aside>
  )
}
