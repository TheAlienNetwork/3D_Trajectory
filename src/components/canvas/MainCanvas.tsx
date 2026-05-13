import { Suspense, useEffect, useMemo } from 'react'
import { Canvas } from '@react-three/fiber'
import { Environment, Stars } from '@react-three/drei'
import * as THREE from 'three'
import { StitchedGround } from '../surface/StitchedGround'
import { PeepholeExcavationVolumes } from '../surface/PeepholeExcavationVolumes'
import { SubsurfaceFormation } from '../surface/SubsurfaceFormation'
import { RigModel } from '../surface/RigModel'
import { WellboreTube, DrillStringTube } from '../trajectory/WellboreTube'
import { TrajectoryCoreLine } from '../trajectory/TrajectoryCoreLine'
import { StationMarkers } from '../trajectory/StationMarkers'
import { StationInspectBlueprintFx } from '../trajectory/StationInspectBlueprintFx'
import { AnticollisionEllipsoids } from '../anticollision/AnticollisionEllipsoids'
import { AnticollisionCrossedEllipses } from '../anticollision/AnticollisionCrossedEllipses'
import { SurveyCameraRig } from './SurveyCameraRig'
import { XrHandSessionBridge } from '../xr/XrHandSessionBridge'
import { ScenePostFx } from './ScenePostFx'
import { DrillRunDriver } from './DrillRunDriver'
import { ThemeToggle3D } from './ThemeToggle3D'
import { GlExposure } from './GlExposure'
import { OffsetWellGlassPortal } from '../offsetwell/OffsetWellGlassPortal'
import { OffsetStationMarkers } from '../trajectory/OffsetStationMarkers'
import { useTrajectoryStore } from '../../state/trajectoryStore'
import { minDistanceBetweenPolylines, c2cClearanceMarginMeters } from '../../domain/separation'

function SceneContent() {
  const darkMode = useTrajectoryStore((s) => s.darkMode)
  const mainT = useTrajectoryStore((s) => s.mainTrajectory)
  const mainSurvey = useTrajectoryStore((s) => s.mainSurvey)
  const offsetSurvey = useTrajectoryStore((s) => s.offsetSurvey)
  const offsetT = useTrajectoryStore((s) => s.offsetTrajectory)
  const extraPadTrajectories = useTrajectoryStore((s) => s.extraPadTrajectories)
  const drillAlong = useTrajectoryStore((s) => s.drillStringAlongHole)
  const drillRunActive = useTrajectoryStore((s) => s.vizDrillRunActive)
  const drillRunProgress = useTrajectoryStore((s) => s.vizDrillRunProgress01)
  const c2cFactor = useTrajectoryStore((s) => s.c2cSeparationFactor)
  const mainRad = useTrajectoryStore((s) => s.mainWellboreRadiusM)
  const offsetRad = useTrajectoryStore((s) => s.offsetWellboreRadiusM)
  const showSubsurfaceDirt = useTrajectoryStore((s) => s.showSubsurfaceDirt)

  const mainPts = useMemo(
    () => (mainT ? mainT.points.map((p) => new THREE.Vector3(p.x, p.y, p.z)) : []),
    [mainT],
  )
  const offsetPts = useMemo(
    () => (offsetT ? offsetT.points.map((p) => new THREE.Vector3(p.x, p.y, p.z)) : []),
    [offsetT],
  )

  const padClearanceStats = useMemo(() => {
    if (mainPts.length === 0) return null
    const polys: THREE.Vector3[][] = []
    if (offsetPts.length > 1) polys.push(offsetPts)
    for (const b of extraPadTrajectories) {
      if (b.trajectory && b.trajectory.points.length > 1) {
        polys.push(b.trajectory.points.map((p) => new THREE.Vector3(p.x, p.y, p.z)))
      }
    }
    if (polys.length === 0) return null
    let worstMarginM = Number.POSITIVE_INFINITY
    let worstDistance = Number.POSITIVE_INFINITY
    for (const poly of polys) {
      const s = minDistanceBetweenPolylines(mainPts, poly)
      if (!Number.isFinite(s.distance)) continue
      const { clearanceMarginM } = c2cClearanceMarginMeters(s.distance, mainRad, offsetRad, c2cFactor)
      if (clearanceMarginM < worstMarginM) {
        worstMarginM = clearanceMarginM
        worstDistance = s.distance
      }
    }
    if (!Number.isFinite(worstMarginM)) return null
    return { worstMarginM, worstDistance }
  }, [mainPts, offsetPts, extraPadTrajectories, mainRad, offsetRad, c2cFactor])

  const clearanceStress01 = useMemo(() => {
    if (!padClearanceStats) return 0
    return THREE.MathUtils.clamp(1 - padClearanceStats.worstMarginM / 24, 0, 1)
  }, [padClearanceStats])

  const anticollisionDanger =
    padClearanceStats != null &&
    (padClearanceStats.worstMarginM < 0 || clearanceStress01 >= 0.62)

  const drillWindowStartT = drillRunActive ? drillRunProgress * Math.max(0.001, 1 - drillAlong) : 0

  useEffect(() => {
    const el = document.getElementById('separation-readout')
    if (!el) return
    if (padClearanceStats == null) {
      el.textContent = 'Offset wells: no stations — add offset survey for separation.'
      return
    }
    const { clearanceMarginM, requiredSeparationM } = c2cClearanceMarginMeters(
      padClearanceStats.worstDistance,
      mainRad,
      offsetRad,
      c2cFactor,
    )
    el.textContent = `Pad worst min C2C 3D: ${padClearanceStats.worstDistance.toFixed(2)} m · required f×(r_main+r_offset): ${requiredSeparationM.toFixed(2)} m · worst clearance margin: ${clearanceMarginM.toFixed(2)} m`
  }, [padClearanceStats, c2cFactor, mainRad, offsetRad])

  const bg = darkMode ? '#01040a' : '#e2e8f0'
  const fogColor = darkMode ? '#020617' : '#cbd5e1'
  const starCount = darkMode ? 11000 : 5000
  const starFactor = darkMode ? 2.75 : 1.35

  if (!mainT) return null

  return (
    <>
      <GlExposure />
      <color attach="background" args={[bg]} />
      <fog attach="fog" args={[fogColor, darkMode ? 900 : 1400, darkMode ? 16000 : 22000]} />
      <Stars
        radius={darkMode ? 560 : 480}
        depth={darkMode ? 88 : 56}
        count={starCount}
        factor={starFactor}
        saturation={darkMode ? 0 : 0.15}
        fade
        speed={darkMode ? 0.35 : 0.2}
      />
      <hemisphereLight
        intensity={darkMode ? 0.38 : 0.55}
        groundColor={darkMode ? '#0f172a' : '#94a3b8'}
        color={darkMode ? '#dbeafe' : '#ffffff'}
      />
      <directionalLight
        castShadow
        position={[220, 420, 200]}
        intensity={darkMode ? 1.35 : 1.65}
        shadow-mapSize={[2048, 2048]}
        color={darkMode ? '#e0f2fe' : '#fff7ed'}
      >
        <orthographicCamera attach="shadow-camera" args={[-720, 720, 720, -720, 1, 2200]} />
      </directionalLight>
      <pointLight
        position={[-120, 180, -80]}
        intensity={darkMode ? 0.42 : 0.22}
        color={darkMode ? '#38bdf8' : '#0ea5e9'}
        distance={2600}
        decay={2}
      />
      <Environment preset="city" environmentIntensity={darkMode ? 0.52 : 0.78} />
      <Suspense fallback={null}>
        <StitchedGround />
        <RigModel />
      </Suspense>
      {showSubsurfaceDirt && <SubsurfaceFormation />}
      <PeepholeExcavationVolumes />
      <TrajectoryCoreLine trajectory={mainT} />
      <WellboreTube trajectory={mainT} />
      <DrillStringTube trajectory={mainT} alongHole={drillAlong} windowStartT={drillWindowStartT} inspectShellSplit />
      {offsetT && offsetT.points.length > 1 && (
        <>
          <WellboreTube
            trajectory={offsetT}
            radius={0.3}
            color={darkMode ? '#3f0f06' : '#7c2d12'}
            emissive={darkMode ? '#7c2d12' : '#ea580c'}
            innerEmissive={darkMode ? '#fdba74' : '#ffedd5'}
          />
          <DrillStringTube
            trajectory={offsetT}
            alongHole={drillAlong}
            windowStartT={drillWindowStartT}
            radius={1.15}
          />
          <OffsetStationMarkers
            trajectory={offsetT}
            survey={offsetSurvey}
            anticollisionDanger={anticollisionDanger}
          />
          <AnticollisionEllipsoids trajectory={offsetT} well="offset" clearanceStress01={clearanceStress01} />
        </>
      )}
      {extraPadTrajectories.map((b) =>
        b.trajectory && b.trajectory.points.length > 1 ? (
          <group key={b.id}>
            <WellboreTube
              trajectory={b.trajectory}
              radius={0.3}
              color={darkMode ? '#3f0f06' : '#7c2d12'}
              emissive={darkMode ? '#7c2d12' : '#ea580c'}
              innerEmissive={darkMode ? '#fdba74' : '#ffedd5'}
            />
            <DrillStringTube
              trajectory={b.trajectory}
              alongHole={drillAlong}
              windowStartT={drillWindowStartT}
              radius={1.15}
            />
            <OffsetStationMarkers
              trajectory={b.trajectory}
              survey={offsetSurvey}
              anticollisionDanger={anticollisionDanger}
              enableGlassPortal={false}
              padExtraWellId={b.id}
            />
            {b.crossedEllipsoidVisual ? (
              <AnticollisionCrossedEllipses trajectory={b.trajectory} clearanceStress01={clearanceStress01} />
            ) : (
              <AnticollisionEllipsoids trajectory={b.trajectory} well="offset" clearanceStress01={clearanceStress01} />
            )}
          </group>
        ) : null,
      )}
      <StationMarkers trajectory={mainT} survey={mainSurvey} anticollisionDanger={anticollisionDanger} />
      <StationInspectBlueprintFx />
      <AnticollisionEllipsoids trajectory={mainT} well="main" clearanceStress01={clearanceStress01} />
      <OffsetWellGlassPortal />
      <ThemeToggle3D />
      <DrillRunDriver />
      <ScenePostFx />
      <SurveyCameraRig />
      <XrHandSessionBridge />
    </>
  )
}

export function MainCanvas() {
  return (
    <Canvas
      shadows
      gl={{
        antialias: true,
        toneMapping: THREE.ACESFilmicToneMapping,
        powerPreference: 'high-performance',
      }}
      camera={{ position: [420, 320, 420], fov: 50, near: 0.35, far: 52000 }}
      onCreated={({ gl }) => {
        gl.shadowMap.type = THREE.PCFSoftShadowMap
      }}
      onPointerMissed={() => {
        const st = useTrajectoryStore.getState()
        if (st.stationC2cPopover) st.clearStationC2cPopover()
        else if (st.offsetWellInspectLocked) st.dismissOffsetWellInspect()
        else if (st.surfacePeepholeMainOpen || st.surfacePeepholeOffsetOpen) st.closeSurfaceMapPeephole()
      }}
    >
      <SceneContent />
    </Canvas>
  )
}
