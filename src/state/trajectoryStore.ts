import { create } from 'zustand'
import * as THREE from 'three'
import type { SurveyStation, TrajectoryResult } from '../domain/surveyTypes'
import { buildTrajectoryPolyline, translateTrajectoryResult } from '../domain/trajectoryMath'
import { c2cClearanceMarginMeters, minDistanceFromPointToPolyline } from '../domain/separation'

export const STATION_INSPECT_CLOSE_ANIM_MS = 920
/** Ease-in duration (ms) when opening AR station inspect — kept in sync with 3D jarvis blend. */
export const STATION_INSPECT_OPEN_ANIM_MS = 1050

export type RigFormat = 'none' | 'glb' | 'obj'

export type CameraFollowWell = 'main' | 'offset'

/** Additional offset wells on the pad (same survey as primary offset, different E/N tie-in). */
export type ExtraPadOffsetSlot = {
  id: string
  name: string
  eastM: number
  northM: number
  /** Renders perpendicular elliptical rings instead of wire spheres at stations. */
  crossedEllipsoidVisual: boolean
}

export type ExtraPadTrajectoryBundle = ExtraPadOffsetSlot & {
  trajectory: TrajectoryResult | null
}

export type StationC2cPopoverState = {
  well: 'main' | 'offset' | 'pad-extra'
  stationIndex: number
  thisWellName: string
  otherWellName: string
  md: number
  inc: number
  azi: number
  c2cM: number
  requiredSeparationM: number
  clearanceMarginM: number
  c2cFactor: number
}

type TrajectoryStore = {
  siteName: string
  /** Display name for main trajectory / wellbore. */
  mainWellName: string
  /** Display name for offset trajectory / wellbore. */
  offsetWellName: string
  lat: number
  lon: number
  tileZoom: number
  tileGrid: number
  mainSurvey: SurveyStation[]
  offsetSurvey: SurveyStation[]
  /** East / North shift applied to offset-well polyline vs main tie-in (m). */
  offsetSurfaceEastM: number
  offsetSurfaceNorthM: number
  mainTrajectory: TrajectoryResult | null
  offsetTrajectory: TrajectoryResult | null
  /** Same offset survey as `offsetSurvey`, translated to other pad slots (for multi-well anticollision demo). */
  extraPadOffsetSlots: ExtraPadOffsetSlot[]
  extraPadTrajectories: ExtraPadTrajectoryBundle[]
  rigObjectUrl: string | null
  rigFormat: RigFormat
  showAnticollision: boolean
  sigmaEastM: number
  sigmaNorthM: number
  sigmaDownM: number
  ellipsoidEveryN: number
  /** Scales combined keep-out radii for C2C clearance readout & ellipsoid envelope. */
  c2cSeparationFactor: number
  /** Nominal survey / hole keep-out radius from centerline — main well (m). */
  mainWellboreRadiusM: number
  /** Nominal keep-out radius — offset well (m). */
  offsetWellboreRadiusM: number
  drillStringAlongHole: number
  focusedStationIndex: number
  cameraFollowWell: CameraFollowWell
  /** Horizontal glass “floor” portal at offset station (fades out after open). */
  offsetGlassPortalActive: boolean
  /** After glass fades, keep offset look-down framing until user dismisses (Esc / click empty / click map away). */
  offsetWellInspectLocked: boolean
  offsetGlassOpenedAt: number
  /** Circular cutouts on satellite ground at main and offset wellheads. */
  surfacePeepholeMainOpen: boolean
  surfacePeepholeOffsetOpen: boolean
  /** When offset peephole is open, optional world XZ override for which pad offset head is hovered. */
  surfacePeepholeOffsetHoleX: number | null
  surfacePeepholeOffsetHoleZ: number | null
  /** Ground imagery opacity (see-through); 1 = solid. */
  surfaceMapOpacity: number
  stationC2cPopover: StationC2cPopoverState | null
  stationArInspectOpen: boolean
  stationInspectOpenedAt: number
  /** When set, survey inspect close animation runs until this timestamp (ms), then cleared. */
  stationInspectCloseAnimUntil: number | null
  setSite: (
    p: Partial<{
      siteName: string
      mainWellName: string
      offsetWellName: string
      lat: number
      lon: number
      tileZoom: number
      tileGrid: number
    }>,
  ) => void
  setOffsetSurface: (p: Partial<{ offsetSurfaceEastM: number; offsetSurfaceNorthM: number }>) => void
  setMainSurvey: (rows: SurveyStation[]) => void
  setOffsetSurvey: (rows: SurveyStation[]) => void
  updateMainRow: (index: number, row: Partial<SurveyStation>) => void
  addMainRow: () => void
  removeMainRow: (index: number) => void
  updateOffsetRow: (index: number, row: Partial<SurveyStation>) => void
  addOffsetRow: () => void
  removeOffsetRow: (index: number) => void
  setRigFile: (url: string | null, format: RigFormat) => void
  setAnticollision: (
    p: Partial<{
      showAnticollision: boolean
      sigmaEastM: number
      sigmaNorthM: number
      sigmaDownM: number
      ellipsoidEveryN: number
      c2cSeparationFactor: number
      mainWellboreRadiusM: number
      offsetWellboreRadiusM: number
    }>,
  ) => void
  setDrillStringAlongHole: (t: number) => void
  focusNextStation: () => void
  focusPrevStation: () => void
  focusFirstStation: () => void
  focusLastStation: () => void
  setFocusedStationIndex: (i: number) => void
  setCameraFollowWell: (w: CameraFollowWell) => void
  /** Move survey tour focus to a station on main or offset (no inspect / glass). */
  goToSurveyStation: (well: CameraFollowWell, index: number) => void
  /** Open main-well AR inspect at index; always opens (does not toggle off if same station). */
  forceOpenStationArInspect: (index: number) => void
  openStationArInspect: (index: number) => void
  closeStationArInspect: () => void
  clearStationInspectCloseAnim: () => void
  openOffsetGlassPortal: (index: number) => void
  /** Hide only the glass mesh after its intro fade; framing may stay locked. */
  hideOffsetGlassPortalVisual: () => void
  /** Exit offset inspect: glass, lock, camera → main, close surface peephole. */
  dismissOffsetWellInspect: () => void
  /** Drive peepholes from map hover (main / offset wellhead zones). Optional XZ pins offset hole to a specific pad wellhead. */
  setSurfacePeepholeHoverState: (
    mainOpen: boolean,
    offsetOpen: boolean,
    offsetHoleXz?: { x: number; z: number } | null,
  ) => void
  closeSurfaceMapPeephole: () => void
  setSurfaceMapOpacity: (opacity: number) => void
  reportStationC2c: (well: 'main' | 'offset', stationIndex: number) => void
  reportPadExtraStationC2c: (extraPadWellId: string, stationIndex: number) => void
  clearStationC2cPopover: () => void
  recompute: () => void
  darkMode: boolean
  toggleDarkMode: () => void
  sidebarOpen: boolean
  toggleSidebar: () => void
  /** Bloom / vignette / chromatic aberration stack. */
  vizCinematicFx: boolean
  toggleVizCinematicFx: () => void
  /** Slide the drill-string window along the hole (presentation). */
  vizDrillRunActive: boolean
  vizDrillRunProgress01: number
  vizDrillRunSpeed: number
  setVizDrillRunActive: (active: boolean) => void
  setVizDrillRunSpeed: (speed: number) => void
  tickVizDrillRun: (dt: number) => void
  /** Vertex corkscrew + material RPM shimmer on drill tubes. */
  vizProceduralDrillMotion: boolean
  setVizProceduralDrillMotion: (on: boolean) => void
  /** Brown subsurface soil prism (large dirt volume under the scene). */
  showSubsurfaceDirt: boolean
  setShowSubsurfaceDirt: (v: boolean) => void
  /** Experimental: webcam / XR test — extra camera yaw (rad) around world up at survey target. */
  gestureDrillOrbitYaw: number
  addGestureDrillOrbitYaw: (deltaRad: number) => void
  /** Extra orbit pitch (rad), tilt around horizontal axis through target (look up / down). */
  gestureDrillOrbitPitch: number
  addGestureDrillOrbitPitch: (deltaRad: number) => void
  /** Non-null triggers immersive session from `XrHandSessionBridge` (inside Canvas). */
  xrSessionRequest: null | { mode: 'immersive-vr' | 'immersive-ar'; nonce: number }
  requestXrHandSession: (mode: 'immersive-vr' | 'immersive-ar') => void
  xrSessionEndRequested: boolean
  requestXrHandSessionEnd: () => void
  xrHandSessionActive: boolean
  xrHandSessionLastError: string | null
  setXrHandSessionActive: (v: boolean) => void
  setXrHandSessionLastError: (msg: string | null) => void
}

function recomputeTrajectories(
  main: SurveyStation[],
  offset: SurveyStation[],
  offsetEastM: number,
  offsetNorthM: number,
  extraSlots: ExtraPadOffsetSlot[],
) {
  const mainTrajectory = buildTrajectoryPolyline(main)
  let offsetTrajectory = offset.length > 0 ? buildTrajectoryPolyline(offset) : null
  if (offsetTrajectory) {
    offsetTrajectory = translateTrajectoryResult(offsetTrajectory, offsetEastM, offsetNorthM)
  }
  const extraPadTrajectories: ExtraPadTrajectoryBundle[] = extraSlots.map((slot) => {
    const base = offset.length > 0 ? buildTrajectoryPolyline(offset) : null
    return {
      ...slot,
      trajectory: base ? translateTrajectoryResult(base, slot.eastM, slot.northM) : null,
    }
  })
  return { mainTrajectory, offsetTrajectory, extraPadTrajectories }
}

function clampIndex(index: number, tr: TrajectoryResult | null) {
  if (!tr || tr.points.length === 0) return 0
  const max = tr.points.length - 1
  return Math.max(0, Math.min(index, max))
}

function sortSurveyRows(rows: SurveyStation[]) {
  return [...rows].sort((a, b) => a.md - b.md)
}

const defaultSurvey: SurveyStation[] = [
  { md: 0, inc: 0, azi: 0 },
  { md: 500, inc: 12, azi: 45 },
  { md: 1200, inc: 25, azi: 52 },
  { md: 2500, inc: 38, azi: 48 },
]

/** Demo offset well: similar profile, shifted in East/North via store translation. */
const defaultOffsetSurvey: SurveyStation[] = [
  { md: 0, inc: 0, azi: 0 },
  { md: 550, inc: 11, azi: 43 },
  { md: 1250, inc: 24, azi: 50 },
  { md: 2480, inc: 36, azi: 47 },
]

const defaultExtraPadOffsetSlots: ExtraPadOffsetSlot[] = [
  {
    id: 'pad-extra-a',
    name: 'Pad offset A',
    eastM: -35,
    northM: 18,
    crossedEllipsoidVisual: true,
  },
  { id: 'pad-extra-b', name: 'Pad offset B', eastM: 55, northM: 22, crossedEllipsoidVisual: false },
  { id: 'pad-extra-c', name: 'Pad offset C', eastM: -20, northM: -40, crossedEllipsoidVisual: false },
  { id: 'pad-extra-d', name: 'Pad offset D', eastM: 30, northM: 55, crossedEllipsoidVisual: false },
]

export const useTrajectoryStore = create<TrajectoryStore>((set, get) => {
  const offsetEast0 = 40
  const offsetNorth0 = -26
  const initial = recomputeTrajectories(
    defaultSurvey,
    defaultOffsetSurvey,
    offsetEast0,
    offsetNorth0,
    defaultExtraPadOffsetSlots,
  )
  return {
    siteName: 'Demo pad',
    mainWellName: 'Main bore',
    offsetWellName: 'Offset well',
    lat: 31.8697,
    lon: -102.3852,
    tileZoom: 18,
    tileGrid: 7,
    mainSurvey: defaultSurvey,
    offsetSurvey: defaultOffsetSurvey,
    offsetSurfaceEastM: offsetEast0,
    offsetSurfaceNorthM: offsetNorth0,
    extraPadOffsetSlots: defaultExtraPadOffsetSlots,
    ...initial,
    rigObjectUrl: null,
    rigFormat: 'none',
    showAnticollision: true,
    sigmaEastM: 6,
    sigmaNorthM: 6,
    sigmaDownM: 3,
    ellipsoidEveryN: 1,
    c2cSeparationFactor: 1.0,
    mainWellboreRadiusM: 0.2159,
    offsetWellboreRadiusM: 0.2159,
    drillStringAlongHole: 0.12,
    focusedStationIndex: 0,
    cameraFollowWell: 'main',
    offsetGlassPortalActive: false,
    offsetWellInspectLocked: false,
    offsetGlassOpenedAt: 0,
    surfacePeepholeMainOpen: false,
    surfacePeepholeOffsetOpen: false,
    surfacePeepholeOffsetHoleX: null,
    surfacePeepholeOffsetHoleZ: null,
    surfaceMapOpacity: 1,
    stationC2cPopover: null,
    stationArInspectOpen: false,
    stationInspectOpenedAt: 0,
    stationInspectCloseAnimUntil: null,
    setSite: (p) => set(p),
    setOffsetSurface: (p) => {
      const nextEast = p.offsetSurfaceEastM ?? get().offsetSurfaceEastM
      const nextNorth = p.offsetSurfaceNorthM ?? get().offsetSurfaceNorthM
      const next = recomputeTrajectories(
        get().mainSurvey,
        get().offsetSurvey,
        nextEast,
        nextNorth,
        get().extraPadOffsetSlots,
      )
      const w = get().cameraFollowWell
      const tr = w === 'offset' ? next.offsetTrajectory : next.mainTrajectory
      set({
        offsetSurfaceEastM: nextEast,
        offsetSurfaceNorthM: nextNorth,
        ...next,
        focusedStationIndex: clampIndex(get().focusedStationIndex, tr),
      })
    },
    setMainSurvey: (rows) => {
      const { offsetSurvey, offsetSurfaceEastM, offsetSurfaceNorthM } = get()
      const next = recomputeTrajectories(
        rows,
        offsetSurvey,
        offsetSurfaceEastM,
        offsetSurfaceNorthM,
        get().extraPadOffsetSlots,
      )
      set({
        mainSurvey: rows,
        ...next,
        stationArInspectOpen: false,
        stationInspectCloseAnimUntil: null,
        offsetGlassPortalActive: false,
        offsetWellInspectLocked: false,
        offsetGlassOpenedAt: 0,
        surfacePeepholeMainOpen: false,
        surfacePeepholeOffsetOpen: false,
        surfacePeepholeOffsetHoleX: null,
        surfacePeepholeOffsetHoleZ: null,
        stationC2cPopover: null,
        cameraFollowWell: 'main',
        focusedStationIndex: clampIndex(get().focusedStationIndex, next.mainTrajectory),
      })
    },
    setOffsetSurvey: (rows) => {
      const { mainSurvey, offsetSurfaceEastM, offsetSurfaceNorthM, cameraFollowWell } = get()
      const next = recomputeTrajectories(
        mainSurvey,
        rows,
        offsetSurfaceEastM,
        offsetSurfaceNorthM,
        get().extraPadOffsetSlots,
      )
      const empty = rows.length === 0
      const tr = empty || cameraFollowWell === 'main' ? next.mainTrajectory : next.offsetTrajectory
      set({
        offsetSurvey: rows,
        ...next,
        cameraFollowWell: empty ? 'main' : cameraFollowWell,
        focusedStationIndex: clampIndex(get().focusedStationIndex, tr),
        offsetGlassPortalActive: false,
        offsetWellInspectLocked: false,
        surfacePeepholeMainOpen: false,
        surfacePeepholeOffsetOpen: false,
        surfacePeepholeOffsetHoleX: null,
        surfacePeepholeOffsetHoleZ: null,
        stationC2cPopover: null,
      })
    },
    updateMainRow: (index, row) => {
      const mainSurvey = get().mainSurvey.map((r, i) => (i === index ? { ...r, ...row } : r))
      const { offsetSurvey, offsetSurfaceEastM, offsetSurfaceNorthM } = get()
      const next = recomputeTrajectories(
        mainSurvey,
        offsetSurvey,
        offsetSurfaceEastM,
        offsetSurfaceNorthM,
        get().extraPadOffsetSlots,
      )
      set({
        mainSurvey,
        ...next,
        stationArInspectOpen: false,
        stationInspectCloseAnimUntil: null,
        offsetGlassPortalActive: false,
        offsetWellInspectLocked: false,
        offsetGlassOpenedAt: 0,
        surfacePeepholeMainOpen: false,
        surfacePeepholeOffsetOpen: false,
        surfacePeepholeOffsetHoleX: null,
        surfacePeepholeOffsetHoleZ: null,
        stationC2cPopover: null,
        cameraFollowWell: 'main',
        focusedStationIndex: clampIndex(get().focusedStationIndex, next.mainTrajectory),
      })
    },
    addMainRow: () => {
      const last = get().mainSurvey[get().mainSurvey.length - 1]
      const next: SurveyStation = last
        ? { md: last.md + 300, inc: last.inc, azi: last.azi }
        : { md: 0, inc: 0, azi: 0 }
      const mainSurvey = [...get().mainSurvey, next]
      const { offsetSurvey, offsetSurfaceEastM, offsetSurfaceNorthM } = get()
      const rec = recomputeTrajectories(
        mainSurvey,
        offsetSurvey,
        offsetSurfaceEastM,
        offsetSurfaceNorthM,
        get().extraPadOffsetSlots,
      )
      set({
        mainSurvey,
        ...rec,
        stationArInspectOpen: false,
        stationInspectCloseAnimUntil: null,
        offsetGlassPortalActive: false,
        offsetWellInspectLocked: false,
        offsetGlassOpenedAt: 0,
        surfacePeepholeMainOpen: false,
        surfacePeepholeOffsetOpen: false,
        surfacePeepholeOffsetHoleX: null,
        surfacePeepholeOffsetHoleZ: null,
        stationC2cPopover: null,
        cameraFollowWell: 'main',
        focusedStationIndex: clampIndex(get().focusedStationIndex, rec.mainTrajectory),
      })
    },
    removeMainRow: (index) => {
      const mainSurvey = get().mainSurvey.filter((_, i) => i !== index)
      const { offsetSurvey, offsetSurfaceEastM, offsetSurfaceNorthM } = get()
      const next = recomputeTrajectories(
        mainSurvey,
        offsetSurvey,
        offsetSurfaceEastM,
        offsetSurfaceNorthM,
        get().extraPadOffsetSlots,
      )
      set({
        mainSurvey,
        ...next,
        stationArInspectOpen: false,
        stationInspectCloseAnimUntil: null,
        offsetGlassPortalActive: false,
        offsetWellInspectLocked: false,
        offsetGlassOpenedAt: 0,
        surfacePeepholeMainOpen: false,
        surfacePeepholeOffsetOpen: false,
        surfacePeepholeOffsetHoleX: null,
        surfacePeepholeOffsetHoleZ: null,
        stationC2cPopover: null,
        cameraFollowWell: 'main',
        focusedStationIndex: clampIndex(get().focusedStationIndex, next.mainTrajectory),
      })
    },
    updateOffsetRow: (index, row) => {
      const offsetSurvey = get().offsetSurvey.map((r, i) => (i === index ? { ...r, ...row } : r))
      const { mainSurvey, offsetSurfaceEastM, offsetSurfaceNorthM, cameraFollowWell } = get()
      const next = recomputeTrajectories(
        mainSurvey,
        offsetSurvey,
        offsetSurfaceEastM,
        offsetSurfaceNorthM,
        get().extraPadOffsetSlots,
      )
      const tr = cameraFollowWell === 'offset' ? next.offsetTrajectory : next.mainTrajectory
      set({ offsetSurvey, ...next, focusedStationIndex: clampIndex(get().focusedStationIndex, tr) })
    },
    addOffsetRow: () => {
      const last = get().offsetSurvey[get().offsetSurvey.length - 1]
      const next: SurveyStation = last
        ? { md: last.md + 300, inc: last.inc, azi: last.azi }
        : { md: 0, inc: 0, azi: 0 }
      const offsetSurvey = [...get().offsetSurvey, next]
      const { mainSurvey, offsetSurfaceEastM, offsetSurfaceNorthM, cameraFollowWell } = get()
      const nextT = recomputeTrajectories(
        mainSurvey,
        offsetSurvey,
        offsetSurfaceEastM,
        offsetSurfaceNorthM,
        get().extraPadOffsetSlots,
      )
      const tr = cameraFollowWell === 'offset' ? nextT.offsetTrajectory : nextT.mainTrajectory
      set({ offsetSurvey, ...nextT, focusedStationIndex: clampIndex(get().focusedStationIndex, tr) })
    },
    removeOffsetRow: (index) => {
      const offsetSurvey = get().offsetSurvey.filter((_, i) => i !== index)
      const { mainSurvey, offsetSurfaceEastM, offsetSurfaceNorthM, cameraFollowWell } = get()
      const next = recomputeTrajectories(
        mainSurvey,
        offsetSurvey,
        offsetSurfaceEastM,
        offsetSurfaceNorthM,
        get().extraPadOffsetSlots,
      )
      const empty = offsetSurvey.length === 0
      const tr = empty || cameraFollowWell === 'main' ? next.mainTrajectory : next.offsetTrajectory
      set({
        offsetSurvey,
        ...next,
        cameraFollowWell: empty ? 'main' : cameraFollowWell,
        focusedStationIndex: clampIndex(get().focusedStationIndex, tr),
        offsetGlassPortalActive: false,
        offsetWellInspectLocked: false,
        stationC2cPopover: null,
        ...(empty
          ? {
              surfacePeepholeOffsetOpen: false,
              surfacePeepholeOffsetHoleX: null,
              surfacePeepholeOffsetHoleZ: null,
            }
          : {}),
      })
    },
    setRigFile: (url, format) => set({ rigObjectUrl: url, rigFormat: format }),
    setAnticollision: (p) => set(p),
    setDrillStringAlongHole: (drillStringAlongHole) => set({ drillStringAlongHole, vizDrillRunActive: false }),
    focusNextStation: () => {
      const { cameraFollowWell, mainTrajectory, offsetTrajectory, focusedStationIndex } = get()
      const tr = cameraFollowWell === 'offset' ? offsetTrajectory : mainTrajectory
      if (!tr?.points.length) return
      set({
        stationArInspectOpen: false,
        stationInspectCloseAnimUntil: null,
        stationC2cPopover: null,
        focusedStationIndex: Math.min(focusedStationIndex + 1, tr.points.length - 1),
        gestureDrillOrbitYaw: 0,
        gestureDrillOrbitPitch: 0,
      })
    },
    focusPrevStation: () => {
      const { cameraFollowWell, mainTrajectory, offsetTrajectory, focusedStationIndex } = get()
      const tr = cameraFollowWell === 'offset' ? offsetTrajectory : mainTrajectory
      if (!tr?.points.length) return
      set({
        stationArInspectOpen: false,
        stationInspectCloseAnimUntil: null,
        stationC2cPopover: null,
        focusedStationIndex: Math.max(0, focusedStationIndex - 1),
        gestureDrillOrbitYaw: 0,
        gestureDrillOrbitPitch: 0,
      })
    },
    focusFirstStation: () => {
      const { cameraFollowWell, mainTrajectory, offsetTrajectory } = get()
      const tr = cameraFollowWell === 'offset' ? offsetTrajectory : mainTrajectory
      if (!tr?.points.length) return
      set({
        stationArInspectOpen: false,
        stationInspectCloseAnimUntil: null,
        stationC2cPopover: null,
        focusedStationIndex: 0,
        gestureDrillOrbitYaw: 0,
        gestureDrillOrbitPitch: 0,
      })
    },
    focusLastStation: () => {
      const { cameraFollowWell, mainTrajectory, offsetTrajectory } = get()
      const tr = cameraFollowWell === 'offset' ? offsetTrajectory : mainTrajectory
      if (!tr?.points.length) return
      set({
        stationArInspectOpen: false,
        stationInspectCloseAnimUntil: null,
        stationC2cPopover: null,
        focusedStationIndex: tr.points.length - 1,
        gestureDrillOrbitYaw: 0,
        gestureDrillOrbitPitch: 0,
      })
    },
    setFocusedStationIndex: (i) => {
      const tr = get().mainTrajectory
      set({
        stationArInspectOpen: false,
        stationInspectCloseAnimUntil: null,
        offsetGlassPortalActive: false,
        offsetWellInspectLocked: false,
        offsetGlassOpenedAt: 0,
        surfacePeepholeMainOpen: false,
        surfacePeepholeOffsetOpen: false,
        surfacePeepholeOffsetHoleX: null,
        surfacePeepholeOffsetHoleZ: null,
        stationC2cPopover: null,
        cameraFollowWell: 'main',
        focusedStationIndex: clampIndex(i, tr),
        gestureDrillOrbitYaw: 0,
        gestureDrillOrbitPitch: 0,
      })
    },
    setCameraFollowWell: (w) => {
      const { mainTrajectory, offsetTrajectory, focusedStationIndex } = get()
      const tr = w === 'offset' ? offsetTrajectory : mainTrajectory
      set({
        cameraFollowWell: w,
        focusedStationIndex: clampIndex(focusedStationIndex, tr),
      })
    },
    goToSurveyStation: (well, index) => {
      const mainTrajectory = get().mainTrajectory
      const offsetTrajectory = get().offsetTrajectory
      const tr = well === 'offset' ? offsetTrajectory : mainTrajectory
      if (!tr?.points.length) return
      const focusedStationIndex = clampIndex(index, tr)
      set({
        cameraFollowWell: well,
        focusedStationIndex,
        stationArInspectOpen: false,
        stationInspectCloseAnimUntil: null,
        stationC2cPopover: null,
        offsetGlassPortalActive: false,
        offsetWellInspectLocked: false,
        offsetGlassOpenedAt: 0,
        surfacePeepholeMainOpen: false,
        surfacePeepholeOffsetOpen: false,
        surfacePeepholeOffsetHoleX: null,
        surfacePeepholeOffsetHoleZ: null,
        gestureDrillOrbitYaw: 0,
        gestureDrillOrbitPitch: 0,
      })
    },
    forceOpenStationArInspect: (index) => {
      const tr = get().mainTrajectory
      if (!tr?.points.length) return
      const focusedStationIndex = clampIndex(index, tr)
      set({
        cameraFollowWell: 'main',
        focusedStationIndex,
        stationArInspectOpen: true,
        stationInspectOpenedAt: Date.now(),
        stationInspectCloseAnimUntil: null,
        offsetGlassPortalActive: false,
        offsetWellInspectLocked: false,
        offsetGlassOpenedAt: 0,
        surfacePeepholeMainOpen: false,
        surfacePeepholeOffsetOpen: false,
        surfacePeepholeOffsetHoleX: null,
        surfacePeepholeOffsetHoleZ: null,
        stationC2cPopover: null,
        gestureDrillOrbitYaw: 0,
        gestureDrillOrbitPitch: 0,
      })
    },
    openStationArInspect: (index) => {
      const tr = get().mainTrajectory
      const focusedStationIndex = clampIndex(index, tr)
      const { stationArInspectOpen, focusedStationIndex: cur } = get()
      if (stationArInspectOpen && cur === focusedStationIndex) {
        set({
          stationArInspectOpen: false,
          offsetGlassPortalActive: false,
          offsetWellInspectLocked: false,
          offsetGlassOpenedAt: 0,
          stationC2cPopover: null,
          stationInspectCloseAnimUntil: Date.now() + STATION_INSPECT_CLOSE_ANIM_MS,
          gestureDrillOrbitYaw: 0,
          gestureDrillOrbitPitch: 0,
        })
        return
      }
      set({
        cameraFollowWell: 'main',
        focusedStationIndex,
        stationArInspectOpen: true,
        stationInspectOpenedAt: Date.now(),
        stationInspectCloseAnimUntil: null,
        offsetGlassPortalActive: false,
        offsetWellInspectLocked: false,
        offsetGlassOpenedAt: 0,
        gestureDrillOrbitYaw: 0,
        gestureDrillOrbitPitch: 0,
      })
    },
    closeStationArInspect: () =>
      set({
        stationArInspectOpen: false,
        stationC2cPopover: null,
        stationInspectCloseAnimUntil: Date.now() + STATION_INSPECT_CLOSE_ANIM_MS,
        gestureDrillOrbitYaw: 0,
        gestureDrillOrbitPitch: 0,
      }),
    clearStationInspectCloseAnim: () => set({ stationInspectCloseAnimUntil: null }),
    openOffsetGlassPortal: (index) => {
      const tr = get().offsetTrajectory
      if (!tr?.points.length) return
      const focusedStationIndex = clampIndex(index, tr)
      set({
        cameraFollowWell: 'offset',
        focusedStationIndex,
        stationArInspectOpen: false,
        stationInspectCloseAnimUntil: null,
        offsetGlassPortalActive: true,
        offsetWellInspectLocked: true,
        offsetGlassOpenedAt: Date.now(),
      })
    },
    hideOffsetGlassPortalVisual: () => set({ offsetGlassPortalActive: false }),
    dismissOffsetWellInspect: () =>
      set({
        offsetWellInspectLocked: false,
        offsetGlassPortalActive: false,
        offsetGlassOpenedAt: 0,
        surfacePeepholeMainOpen: false,
        surfacePeepholeOffsetOpen: false,
        surfacePeepholeOffsetHoleX: null,
        surfacePeepholeOffsetHoleZ: null,
        stationC2cPopover: null,
        cameraFollowWell: 'main',
      }),
    setSurfacePeepholeHoverState: (mainOpen, offsetOpen, offsetHoleXz) =>
      set((s) => {
        const holeX = offsetOpen && offsetHoleXz ? offsetHoleXz.x : null
        const holeZ = offsetOpen && offsetHoleXz ? offsetHoleXz.z : null
        if (
          s.surfacePeepholeMainOpen === mainOpen &&
          s.surfacePeepholeOffsetOpen === offsetOpen &&
          (s.surfacePeepholeOffsetHoleX ?? null) === holeX &&
          (s.surfacePeepholeOffsetHoleZ ?? null) === holeZ
        )
          return s
        return {
          surfacePeepholeMainOpen: mainOpen,
          surfacePeepholeOffsetOpen: offsetOpen,
          surfacePeepholeOffsetHoleX: holeX,
          surfacePeepholeOffsetHoleZ: holeZ,
        }
      }),
    closeSurfaceMapPeephole: () =>
      set({
        surfacePeepholeMainOpen: false,
        surfacePeepholeOffsetOpen: false,
        surfacePeepholeOffsetHoleX: null,
        surfacePeepholeOffsetHoleZ: null,
      }),
    setSurfaceMapOpacity: (opacity) =>
      set({ surfaceMapOpacity: Math.max(0.06, Math.min(1, opacity)) }),
    clearStationC2cPopover: () => set({ stationC2cPopover: null }),
    reportStationC2c: (well, stationIndex) => {
      const mainT = get().mainTrajectory
      const offT = get().offsetTrajectory
      const mainName = get().mainWellName
      const offName = get().offsetWellName
      const mainRad = get().mainWellboreRadiusM
      const offRad = get().offsetWellboreRadiusM
      const f = get().c2cSeparationFactor
      const mainSurvey = sortSurveyRows(get().mainSurvey)
      const offSurvey = sortSurveyRows(get().offsetSurvey)
      if (well === 'main') {
        if (!mainT?.points[stationIndex]) return
        const p = mainT.points[stationIndex]
        const pt = new THREE.Vector3(p.x, p.y, p.z)
        let c2cM = Number.NaN
        let clearanceMarginM = Number.NaN
        let requiredSeparationM = Number.NaN
        if (offT && offT.points.length > 0) {
          const poly = offT.points.map((q) => new THREE.Vector3(q.x, q.y, q.z))
          c2cM = minDistanceFromPointToPolyline(pt, poly)
          const m = c2cClearanceMarginMeters(c2cM, mainRad, offRad, f)
          clearanceMarginM = m.clearanceMarginM
          requiredSeparationM = m.requiredSeparationM
        }
        const st = mainSurvey[stationIndex]
        set({
          stationC2cPopover: {
            well: 'main',
            stationIndex,
            thisWellName: mainName,
            otherWellName: offName,
            md: st?.md ?? 0,
            inc: st?.inc ?? 0,
            azi: st?.azi ?? 0,
            c2cM,
            requiredSeparationM,
            clearanceMarginM,
            c2cFactor: f,
          },
        })
        return
      }
      if (!offT?.points[stationIndex]) return
      const p = offT.points[stationIndex]
      const pt = new THREE.Vector3(p.x, p.y, p.z)
      let c2cM = Number.NaN
      let clearanceMarginM = Number.NaN
      let requiredSeparationM = Number.NaN
      if (mainT && mainT.points.length > 0) {
        const poly = mainT.points.map((q) => new THREE.Vector3(q.x, q.y, q.z))
        c2cM = minDistanceFromPointToPolyline(pt, poly)
        const m = c2cClearanceMarginMeters(c2cM, mainRad, offRad, f)
        clearanceMarginM = m.clearanceMarginM
        requiredSeparationM = m.requiredSeparationM
      }
      const st = offSurvey[stationIndex]
      set({
        stationC2cPopover: {
          well: 'offset',
          stationIndex,
          thisWellName: offName,
          otherWellName: mainName,
          md: st?.md ?? 0,
          inc: st?.inc ?? 0,
          azi: st?.azi ?? 0,
          c2cM,
          requiredSeparationM,
          clearanceMarginM,
          c2cFactor: f,
        },
      })
    },
    reportPadExtraStationC2c: (extraPadWellId, stationIndex) => {
      const mainT = get().mainTrajectory
      const bundle = get().extraPadTrajectories.find((b) => b.id === extraPadWellId)
      const extraT = bundle?.trajectory
      const mainName = get().mainWellName
      const mainRad = get().mainWellboreRadiusM
      const offRad = get().offsetWellboreRadiusM
      const f = get().c2cSeparationFactor
      const offSurvey = sortSurveyRows(get().offsetSurvey)
      if (!extraT?.points[stationIndex]) return
      const p = extraT.points[stationIndex]
      const pt = new THREE.Vector3(p.x, p.y, p.z)
      let c2cM = Number.NaN
      let clearanceMarginM = Number.NaN
      let requiredSeparationM = Number.NaN
      if (mainT && mainT.points.length > 0) {
        const poly = mainT.points.map((q) => new THREE.Vector3(q.x, q.y, q.z))
        c2cM = minDistanceFromPointToPolyline(pt, poly)
        const m = c2cClearanceMarginMeters(c2cM, mainRad, offRad, f)
        clearanceMarginM = m.clearanceMarginM
        requiredSeparationM = m.requiredSeparationM
      }
      const st = offSurvey[stationIndex]
      const thisName = bundle?.name ?? 'Pad offset'
      set({
        stationC2cPopover: {
          well: 'pad-extra',
          stationIndex,
          thisWellName: thisName,
          otherWellName: mainName,
          md: st?.md ?? 0,
          inc: st?.inc ?? 0,
          azi: st?.azi ?? 0,
          c2cM,
          requiredSeparationM,
          clearanceMarginM,
          c2cFactor: f,
        },
      })
    },
    recompute: () => {
      const {
        mainSurvey,
        offsetSurvey,
        focusedStationIndex,
        offsetSurfaceEastM,
        offsetSurfaceNorthM,
        cameraFollowWell,
      } = get()
      const next = recomputeTrajectories(
        mainSurvey,
        offsetSurvey,
        offsetSurfaceEastM,
        offsetSurfaceNorthM,
        get().extraPadOffsetSlots,
      )
      const tr = cameraFollowWell === 'offset' ? next.offsetTrajectory : next.mainTrajectory
      set({
        ...next,
        stationArInspectOpen: false,
        stationInspectCloseAnimUntil: null,
        offsetGlassPortalActive: false,
        offsetWellInspectLocked: false,
        offsetGlassOpenedAt: 0,
        surfacePeepholeMainOpen: false,
        surfacePeepholeOffsetOpen: false,
        surfacePeepholeOffsetHoleX: null,
        surfacePeepholeOffsetHoleZ: null,
        stationC2cPopover: null,
        cameraFollowWell: 'main',
        focusedStationIndex: clampIndex(focusedStationIndex, tr),
      })
    },
    darkMode: true,
    toggleDarkMode: () => set((s) => ({ darkMode: !s.darkMode })),
    sidebarOpen: true,
    toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
    vizCinematicFx: true,
    toggleVizCinematicFx: () => set((s) => ({ vizCinematicFx: !s.vizCinematicFx })),
    vizDrillRunActive: false,
    vizDrillRunProgress01: 0,
    vizDrillRunSpeed: 0.058,
    setVizDrillRunActive: (active) => set({ vizDrillRunActive: active }),
    setVizDrillRunSpeed: (speed) =>
      set({ vizDrillRunSpeed: Math.max(0.012, Math.min(0.22, speed)) }),
    tickVizDrillRun: (dt) =>
      set((s) => {
        if (!s.vizDrillRunActive) return s
        return { vizDrillRunProgress01: (s.vizDrillRunProgress01 + dt * s.vizDrillRunSpeed) % 1 }
      }),
    vizProceduralDrillMotion: true,
    setVizProceduralDrillMotion: (on) => set({ vizProceduralDrillMotion: on }),
    showSubsurfaceDirt: true,
    setShowSubsurfaceDirt: (showSubsurfaceDirt) => set({ showSubsurfaceDirt }),
    gestureDrillOrbitYaw: 0,
    addGestureDrillOrbitYaw: (deltaRad) =>
      set((s) => ({
        gestureDrillOrbitYaw: Math.max(-1.55, Math.min(1.55, s.gestureDrillOrbitYaw + deltaRad)),
      })),
    gestureDrillOrbitPitch: 0,
    addGestureDrillOrbitPitch: (deltaRad) =>
      set((s) => ({
        gestureDrillOrbitPitch: Math.max(-1.05, Math.min(1.05, s.gestureDrillOrbitPitch + deltaRad)),
      })),
    xrSessionRequest: null,
    requestXrHandSession: (mode) =>
      set({
        xrSessionRequest: { mode, nonce: Date.now() },
        xrHandSessionLastError: null,
      }),
    xrSessionEndRequested: false,
    requestXrHandSessionEnd: () => set({ xrSessionEndRequested: true }),
    xrHandSessionActive: false,
    xrHandSessionLastError: null,
    setXrHandSessionActive: (xrHandSessionActive) => set({ xrHandSessionActive }),
    setXrHandSessionLastError: (xrHandSessionLastError) => set({ xrHandSessionLastError }),
  }
})
