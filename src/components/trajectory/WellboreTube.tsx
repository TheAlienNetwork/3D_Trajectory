import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { CatmullRomCurve3 } from 'three'
import {
  trajectoryToVectors,
  catmullUAtSurveyIndex,
  STATION_INSPECT_CURVE_U_HALF_SPAN,
} from '../../domain/trajectoryMath'
import type { TrajectoryResult } from '../../domain/surveyTypes'
import {
  useTrajectoryStore,
  STATION_INSPECT_CLOSE_ANIM_MS,
  STATION_INSPECT_OPEN_ANIM_MS,
} from '../../state/trajectoryStore'

function easeOutCubic(t: number) {
  return 1 - (1 - t) ** 3
}

function jarvisInspect01(): number {
  const st = useTrajectoryStore.getState()
  const now = Date.now()
  if (st.stationArInspectOpen) {
    return THREE.MathUtils.clamp(
      easeOutCubic((now - st.stationInspectOpenedAt) / STATION_INSPECT_OPEN_ANIM_MS),
      0,
      1,
    )
  }
  const until = st.stationInspectCloseAnimUntil
  if (until != null && now < until) {
    return THREE.MathUtils.clamp((until - now) / STATION_INSPECT_CLOSE_ANIM_MS, 0, 1)
  }
  return 0
}

/** Samples [u0, u1] ⊂ [0,1] along the same Catmull curve as the full wellbore (for sliding drill window). */
function curveWindowAlongHole(points: THREE.Vector3[], u0: number, u1: number): THREE.Vector3[] {
  if (points.length < 2) return points
  const curve = new CatmullRomCurve3(points, false, 'catmullrom', 0.18)
  const a = THREE.MathUtils.clamp(Math.min(u0, u1), 0, 1)
  const b = THREE.MathUtils.clamp(Math.max(u0, u1), Math.min(a + 0.025, 1), 1)
  const span = Math.max(0.02, b - a)
  const n = Math.max(8, Math.ceil(76 * span))
  const out: THREE.Vector3[] = []
  for (let i = 0; i <= n; i++) {
    out.push(curve.getPoint(a + (span * i) / n))
  }
  return out
}

function installDrillHelixWobble(mat: THREE.MeshPhysicalMaterial) {
  if (mat.userData.drillHelixInstalled) return
  mat.userData.drillHelixInstalled = true
  const uDrillTime = new THREE.Uniform(0)
  const uHelixAmp = new THREE.Uniform(1)
  mat.userData.drillMotionUniforms = { uDrillTime, uHelixAmp }
  const baseKey = mat.customProgramCacheKey?.bind(mat)
  mat.customProgramCacheKey = function () {
    return `${baseKey ? baseKey() : 'p'}+helix1`
  }
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uDrillTime = uDrillTime
    shader.uniforms.uHelixAmp = uHelixAmp
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uDrillTime;\nuniform float uHelixAmp;\n')
      .replace(
        '#include <displacementmap_vertex>',
        `#include <displacementmap_vertex>
{
  vec3 helixDir = cross( normalize( normal ), vec3( 0.0, 1.0, 0.0 ) );
  if ( length( helixDir ) < 1e-3 ) helixDir = cross( normalize( normal ), vec3( 1.0, 0.0, 0.0 ) );
  helixDir = normalize( helixDir );
  float turns = vUv.x * 39.269908;
  transformed += helixDir * sin( turns + uDrillTime * 1.15 ) * 0.048 * uHelixAmp;
}`,
      )
  }
  mat.needsUpdate = true
}

export function WellboreTube({
  trajectory,
  radius = 0.38,
  color,
  emissive,
  innerEmissive,
}: {
  trajectory: TrajectoryResult
  radius?: number
  color?: string
  emissive?: string
  innerEmissive?: string
}) {
  const darkMode = useTrajectoryStore((s) => s.darkMode)
  const outerColor = color ?? (darkMode ? '#031a25' : '#0e4a5f')
  const outerEmissive = emissive ?? (darkMode ? '#0a3d4d' : '#155e75')
  const coreEmissive = innerEmissive ?? (darkMode ? '#5eead4' : '#0d9488')
  const points = useMemo(() => trajectoryToVectors(trajectory), [trajectory])
  const { outerGeom, innerGeom, glowGeom } = useMemo(() => {
    if (points.length < 2) return { outerGeom: null, innerGeom: null, glowGeom: null }
    const curve = new CatmullRomCurve3(points, false, 'catmullrom', 0.32)
    const tubular = Math.min(320, Math.max(52, 34 + points.length * 22))
    const outer = new THREE.TubeGeometry(curve, tubular, radius, 12, false)
    const inner = new THREE.TubeGeometry(curve, tubular, radius * 0.38, 8, false)
    const glow = new THREE.TubeGeometry(curve, tubular, radius * 1.14, 6, false)
    return { outerGeom: outer, innerGeom: inner, glowGeom: glow }
  }, [points, radius])

  useEffect(() => {
    return () => {
      outerGeom?.dispose()
      innerGeom?.dispose()
      glowGeom?.dispose()
    }
  }, [outerGeom, innerGeom, glowGeom])

  if (!outerGeom || !innerGeom) return null

  const glowColor = darkMode ? '#22d3ee' : '#0ea5e9'

  return (
    <group>
      {glowGeom && (
        <mesh geometry={glowGeom} renderOrder={1}>
          <meshBasicMaterial
            color={glowColor}
            transparent
            opacity={darkMode ? 0.14 : 0.1}
            depthWrite={false}
            toneMapped={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      )}
      <mesh castShadow receiveShadow geometry={outerGeom}>
        <meshPhysicalMaterial
          color={outerColor}
          emissive={outerEmissive}
          emissiveIntensity={darkMode ? 0.16 : 0.1}
          metalness={darkMode ? 0.62 : 0.48}
          roughness={darkMode ? 0.24 : 0.32}
          clearcoat={1}
          clearcoatRoughness={0.14}
          iridescence={darkMode ? 0.62 : 0.4}
          iridescenceIOR={1.28}
          specularIntensity={1.15}
          specularColor={darkMode ? '#7dd3fc' : '#bae6fd'}
          transmission={darkMode ? 0.12 : 0.06}
          thickness={0.35}
          attenuationColor="#0c4a6e"
          attenuationDistance={0.45}
        />
      </mesh>
      <mesh receiveShadow geometry={innerGeom}>
        <meshPhysicalMaterial
          color={darkMode ? '#164e63' : '#ccfbf1'}
          emissive={coreEmissive}
          emissiveIntensity={darkMode ? 0.72 : 0.45}
          metalness={0.15}
          roughness={0.42}
          toneMapped={false}
          transparent
          opacity={0.92}
          depthWrite={false}
        />
      </mesh>
    </group>
  )
}

export function DrillStringTube({
  trajectory,
  radius = 2.05,
  alongHole = 0.12,
  windowStartT = 0,
  inspectShellSplit = false,
}: {
  trajectory: TrajectoryResult
  radius?: number
  alongHole?: number
  /** Normalized start along hole (0 = surface); used with playback to slide the window. */
  windowStartT?: number
  /** Main well only: survey inspect opens a physical gap in the tube at the focused station. */
  inspectShellSplit?: boolean
}) {
  const darkMode = useTrajectoryStore((s) => s.darkMode)
  const proceduralOn = useTrajectoryStore((s) => s.vizProceduralDrillMotion)
  const stationArInspectOpen = useTrajectoryStore((s) => s.stationArInspectOpen)
  const closeAnimUntil = useTrajectoryStore((s) => s.stationInspectCloseAnimUntil)
  const cameraFollowWell = useTrajectoryStore((s) => s.cameraFollowWell)
  const focusedIdx = useTrajectoryStore((s) => s.focusedStationIndex)
  const points = useMemo(() => trajectoryToVectors(trajectory), [trajectory])
  const u0 = Math.max(0, Math.min(1, windowStartT))
  const span = Math.max(0.03, Math.min(1, alongHole))
  const u1 = Math.min(1, u0 + span)

  const showInspectSplit =
    inspectShellSplit &&
    cameraFollowWell === 'main' &&
    (stationArInspectOpen || (closeAnimUntil != null && Date.now() < closeAnimUntil))

  const splitGeoms = useMemo(() => {
    if (!showInspectSplit || points.length < 2) return { lo: null as THREE.TubeGeometry | null, hi: null as THREE.TubeGeometry | null }
    const { u } = catmullUAtSurveyIndex(points, focusedIdx, 0.18)
    /** Match shard band in `StationInspectBlueprintFx` (+ hairline clearance). */
    const gapHalf = STATION_INSPECT_CURVE_U_HALF_SPAN + 0.002
    const loEnd = THREE.MathUtils.clamp(u - gapHalf, 0.004, 0.996)
    const hiStart = THREE.MathUtils.clamp(u + gapHalf, 0.004, 0.996)
    if (hiStart - loEnd < 0.022) return { lo: null, hi: null }
    const segLo = curveWindowAlongHole(points, 0, loEnd)
    const segHi = curveWindowAlongHole(points, hiStart, 1)
    if (segLo.length < 2 || segHi.length < 2) return { lo: null, hi: null }
    const tubular = Math.min(200, Math.max(48, 36 + points.length * 14))
    const cLo = new CatmullRomCurve3(segLo, false, 'catmullrom', 0.18)
    const cHi = new CatmullRomCurve3(segHi, false, 'catmullrom', 0.18)
    return {
      lo: new THREE.TubeGeometry(cLo, tubular, radius, 12, false),
      hi: new THREE.TubeGeometry(cHi, tubular, radius, 12, false),
    }
  }, [showInspectSplit, points, focusedIdx, radius])

  const geom = useMemo(() => {
    const seg = curveWindowAlongHole(points, u0, u1)
    if (seg.length < 2) return null
    const curve = new CatmullRomCurve3(seg, false, 'catmullrom', 0.18)
    return new THREE.TubeGeometry(curve, 76, radius, 12, false)
  }, [points, u0, u1, radius])

  const drillMat = useMemo(
    () =>
      new THREE.MeshPhysicalMaterial({
        color: darkMode ? '#cbd5e1' : '#f1f5f9',
        emissive: darkMode ? '#475569' : '#94a3b8',
        emissiveIntensity: darkMode ? 0.1 : 0.06,
        metalness: 0.92,
        roughness: 0.18,
        clearcoat: 1,
        clearcoatRoughness: 0.08,
        specularIntensity: 1.25,
        specularColor: '#f8fafc',
        transparent: false,
        opacity: 1,
        depthWrite: true,
      }),
    [darkMode],
  )

  const matRef = useRef<THREE.MeshPhysicalMaterial>(drillMat)

  useLayoutEffect(() => {
    matRef.current = drillMat
    installDrillHelixWobble(drillMat)
  }, [drillMat])

  useEffect(() => {
    return () => {
      geom?.dispose()
      splitGeoms.lo?.dispose()
      splitGeoms.hi?.dispose()
      drillMat.dispose()
    }
  }, [geom, splitGeoms.lo, splitGeoms.hi, drillMat])

  const baseEmissive = darkMode ? 0.1 : 0.06

  useFrame((state) => {
    const st = useTrajectoryStore.getState()
    const cu = st.stationInspectCloseAnimUntil
    if (cu != null && Date.now() >= cu) {
      st.clearStationInspectCloseAnim()
    }

    const m = matRef.current
    const u = m.userData.drillMotionUniforms as
      | { uDrillTime: THREE.Uniform<number>; uHelixAmp: THREE.Uniform<number> }
      | undefined
    if (u) {
      u.uDrillTime.value = state.clock.elapsedTime
      u.uHelixAmp.value = proceduralOn ? 1 : 0
    }
    const rpm = Math.sin(state.clock.elapsedTime * 10.4) * 0.085
    m.emissiveIntensity = proceduralOn ? baseEmissive * (1 + rpm) : baseEmissive
  })

  const ghost =
    inspectShellSplit &&
    stationArInspectOpen &&
    cameraFollowWell === 'main' &&
    jarvisInspect01() < 0.05

  if (splitGeoms.lo && splitGeoms.hi) {
    drillMat.transparent = false
    drillMat.opacity = 1
    drillMat.depthWrite = true
    return (
      <group>
        <mesh castShadow receiveShadow geometry={splitGeoms.lo} material={drillMat} />
        <mesh castShadow receiveShadow geometry={splitGeoms.hi} material={drillMat} />
      </group>
    )
  }

  if (!geom) return null

  drillMat.transparent = ghost
  drillMat.opacity = ghost ? 0.08 : 1
  drillMat.depthWrite = !ghost

  return <mesh castShadow receiveShadow geometry={geom} material={drillMat} />
}
