import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { CatmullRomCurve3 } from 'three'
import * as THREE from 'three'
import { trajectoryToVectors } from '../../domain/trajectoryMath'
import { useTrajectoryStore } from '../../state/trajectoryStore'

/** ~10 ft — rim / wall ring at the map cutout; inner column is carved separately. */
const PIT_DEPTH_M = 10 * 0.3048
/** Deep “air shaft” through dirt fill (m) — occludes brown subsurface in the peephole view cone. */
const VOID_DEPTH_M = 52
const TARGET_R = 28
const DAMP = 4.2
/** Short drill glimpse along first survey segment (m). */
const DRILL_GLIMPSE_LEN_M = 11
const DRILL_GLIMPSE_RAD_M = 0.38
/** Tech wireframe: half-length along hole axis (m). */
const TECH_CAGE_HALF_LEN_M = 7.2
/** Center of tech stack along hole from tie-in toward first segment (m) — lower in the peephole view. */
const TECH_CAGE_CENTER_ALONG_HOLE_M = 13.5
/** Collar radius around the drill glimpse tube (m). */
const TECH_CAGE_RADIUS_M = Math.max(DRILL_GLIMPSE_RAD_M * 4.25 + 0.32, 0.92)
/** Keep wireframe + rings fully under the surface station orb (radius up to ~2.8 m + pad). */
const SURFACE_ORB_Y_CLEARANCE_BELOW_TIE_IN_M = 3.55

/** Pit wall: wider bottom opening = more visible hole when subsurface dirt prism is on. */
const PIT_WALL_TOP_R = 1
const PIT_WALL_BOT_R = 0.66
/** Floor ring inner radius — larger = thinner dirt annulus at pit floor. */
const FLOOR_RING_INNER = 0.68

function applyPitWallDirtGradient(geom: THREE.CylinderGeometry, darkMode: boolean, height: number) {
  const pos = geom.attributes.position
  const colors = new Float32Array(pos.count * 3)
  const cTop = new THREE.Color(darkMode ? '#7a6a58' : '#9c8874')
  const cMid = new THREE.Color(darkMode ? '#4d4034' : '#6e5a48')
  const cBot = new THREE.Color(darkMode ? '#0c0a08' : '#181410')
  const halfH = height * 0.5
  const c = new THREE.Color()
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i)
    const t = THREE.MathUtils.clamp((y + halfH) / height, 0, 1)
    if (t < 0.45) c.copy(cBot).lerp(cMid, t / 0.45)
    else c.copy(cMid).lerp(cTop, (t - 0.45) / 0.55)
    colors[i * 3] = c.r
    colors[i * 3 + 1] = c.g
    colors[i * 3 + 2] = c.b
  }
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3))
}

/** Unit verticals + latitude rings for LineSegments (scaled in world per frame). */
function createTechCageLineGeometry(unitR: number, halfH: number, nLong: number, nRing: number): THREE.BufferGeometry {
  const p: number[] = []
  for (let i = 0; i < nLong; i++) {
    const a = (i / nLong) * Math.PI * 2
    const x = Math.cos(a) * unitR
    const z = Math.sin(a) * unitR
    p.push(x, halfH, z, x, -halfH, z)
  }
  for (let r = 0; r <= nRing; r++) {
    const y = halfH - (r / nRing) * 2 * halfH
    for (let i = 0; i < nLong; i++) {
      const a0 = (i / nLong) * Math.PI * 2
      const a1 = ((i + 1) / nLong) * Math.PI * 2
      p.push(
        Math.cos(a0) * unitR,
        y,
        Math.sin(a0) * unitR,
        Math.cos(a1) * unitR,
        y,
        Math.sin(a1) * unitR,
      )
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3))
  return g
}

/**
 * Positions tech cage + rings along the hole axis (drill string direction), centered
 * farther downhole than the void column, with spin about the string.
 */
function placeTechAroundDrillString(
  cage: THREE.LineSegments,
  rings: THREE.Group,
  p0: THREE.Vector3,
  p1: THREE.Vector3 | undefined,
  techBlend01: number,
  dt: number,
  spinAccum: { current: number },
  tmpDir: THREE.Vector3,
  tmpAnchor: THREE.Vector3,
  tmpQAlign: THREE.Quaternion,
  tmpQSpin: THREE.Quaternion,
  worldUp: THREE.Vector3,
) {
  if (p1) {
    tmpDir.subVectors(p1, p0)
  } else {
    tmpDir.set(0, -1, 0)
  }
  if (tmpDir.lengthSq() < 1e-10) tmpDir.set(0, -1, 0)
  tmpDir.normalize()

  const along = Math.min(TECH_CAGE_CENTER_ALONG_HOLE_M, Math.max(2.6, DRILL_GLIMPSE_LEN_M * 0.98))
  tmpAnchor.copy(p0).addScaledVector(tmpDir, along)

  const half = TECH_CAGE_HALF_LEN_M
  const R = TECH_CAGE_RADIUS_M
  const dy = Math.abs(tmpDir.y)
  const radialWorldY = R * Math.sqrt(Math.max(0, 1 - dy * dy))
  const maxYEst = tmpAnchor.y + half * dy + radialWorldY
  const floorY = p0.y - SURFACE_ORB_Y_CLEARANCE_BELOW_TIE_IN_M
  if (maxYEst > floorY) tmpAnchor.y -= maxYEst - floorY

  tmpQAlign.setFromUnitVectors(worldUp, tmpDir)
  spinAccum.current += dt * (0.34 + 0.88 * techBlend01)
  tmpQSpin.setFromAxisAngle(worldUp, spinAccum.current)
  cage.quaternion.copy(tmpQAlign).multiply(tmpQSpin)
  cage.position.copy(tmpAnchor)
  cage.scale.set(TECH_CAGE_RADIUS_M, 1, TECH_CAGE_RADIUS_M)

  rings.position.copy(tmpAnchor)
  rings.quaternion.copy(cage.quaternion)

  const n = rings.children.length
  for (let i = 0; i < n; i++) {
    const m = rings.children[i] as THREE.Mesh
    const t = n <= 1 ? 0.5 : i / (n - 1)
    const yLocal = half * (1 - 2 * t)
    m.position.set(0, yLocal, 0)
    m.rotation.set(-Math.PI / 2, 0, i * 0.31 + techBlend01 * 0.18)
    const s = TECH_CAGE_RADIUS_M * (0.995 - i * 0.006)
    m.scale.set(s, s, s)
  }
}

function offsetHeadY(
  mainT: ReturnType<typeof useTrajectoryStore.getState>['mainTrajectory'],
  offT: ReturnType<typeof useTrajectoryStore.getState>['offsetTrajectory'],
  extras: ReturnType<typeof useTrajectoryStore.getState>['extraPadTrajectories'],
  hx: number | null,
  hz: number | null,
): number {
  const eps = 0.85
  if (hx != null && hz != null) {
    const p0o = offT?.points?.[0]
    if (p0o && Math.hypot(p0o.x - hx, p0o.z - hz) < eps) return p0o.y
    for (const b of extras) {
      const p0 = b.trajectory?.points?.[0]
      if (p0 && Math.hypot(p0.x - hx, p0.z - hz) < eps) return p0.y
    }
  }
  return offT?.points?.[0]?.y ?? mainT?.points?.[0]?.y ?? 0
}

function voidRadiusBlended(mapHoleRadiusM: number, dirtPeepholeStyle01: number) {
  const narrow = THREE.MathUtils.clamp(mapHoleRadiusM * 0.128, 2.35, 4.85)
  const wide = THREE.MathUtils.clamp(narrow * 1.55, 3.15, 7.4)
  return narrow + (wide - narrow) * dirtPeepholeStyle01
}

function buildDrillGlimpseTube(
  p0: THREE.Vector3,
  p1: THREE.Vector3 | undefined,
  darkMode: boolean,
): { geom: THREE.TubeGeometry; mat: THREE.MeshStandardMaterial; origin: THREE.Vector3 } | null {
  const end = p1 ?? p0.clone().add(new THREE.Vector3(0, -1, 0))
  const dir = end.clone().sub(p0)
  if (dir.lengthSq() < 1e-8) {
    dir.set(0, -1, 0)
  } else {
    dir.normalize()
  }
  const dLen = p0.distanceTo(end)
  const L = Math.max(2.5, Math.min(DRILL_GLIMPSE_LEN_M, (dLen > 0.1 ? dLen : DRILL_GLIMPSE_LEN_M) * 1.12))
  const pB = dir.clone().multiplyScalar(L)
  const curve = new CatmullRomCurve3([new THREE.Vector3(0, 0, 0), pB], false, 'catmullrom', 0.22)
  const tubular = Math.max(24, Math.ceil(L * 5))
  const geom = new THREE.TubeGeometry(curve, tubular, DRILL_GLIMPSE_RAD_M, 10, false)
  const mat = new THREE.MeshStandardMaterial({
    color: darkMode ? '#cbd5e1' : '#e2e8f0',
    emissive: darkMode ? '#334155' : '#94a3b8',
    emissiveIntensity: darkMode ? 0.12 : 0.08,
    metalness: 0.88,
    roughness: 0.22,
    depthWrite: true,
    transparent: true,
    opacity: 1,
  })
  return { geom, mat, origin: p0.clone() }
}

/**
 * Map peepholes: shallow soil ring + deep inner void + drill glimpse. When subsurface dirt is on,
 * the pit reads as a larger hole (wider void, fainter walls). When subsurface dirt is off, brown
 * pit meshes cross-fade into a rotating tech cage (line grid + emissive torus stack).
 */
export function PeepholeExcavationVolumes() {
  const mainTrajectory = useTrajectoryStore((s) => s.mainTrajectory)
  const offsetTrajectory = useTrajectoryStore((s) => s.offsetTrajectory)
  const extraPadTrajectories = useTrajectoryStore((s) => s.extraPadTrajectories)
  const surfacePeepholeMainOpen = useTrajectoryStore((s) => s.surfacePeepholeMainOpen)
  const surfacePeepholeOffsetOpen = useTrajectoryStore((s) => s.surfacePeepholeOffsetOpen)
  const surfacePeepholeOffsetHoleX = useTrajectoryStore((s) => s.surfacePeepholeOffsetHoleX)
  const surfacePeepholeOffsetHoleZ = useTrajectoryStore((s) => s.surfacePeepholeOffsetHoleZ)
  const darkMode = useTrajectoryStore((s) => s.darkMode)
  const showSubsurfaceDirt = useTrajectoryStore((s) => s.showSubsurfaceDirt)
  const r0 = useRef(0)
  const r1 = useRef(0)
  const wallMainRef = useRef<THREE.Mesh>(null)
  const floorRingMainRef = useRef<THREE.Mesh>(null)
  const rimMainRef = useRef<THREE.Mesh>(null)
  const voidMainRef = useRef<THREE.Mesh>(null)
  const voidCapMainRef = useRef<THREE.Mesh>(null)
  const drillMainRef = useRef<THREE.Mesh>(null)
  const wallOffRef = useRef<THREE.Mesh>(null)
  const floorRingOffRef = useRef<THREE.Mesh>(null)
  const rimOffRef = useRef<THREE.Mesh>(null)
  const voidOffRef = useRef<THREE.Mesh>(null)
  const voidCapOffRef = useRef<THREE.Mesh>(null)
  const drillOffRef = useRef<THREE.Mesh>(null)
  const techCageMainRef = useRef<THREE.LineSegments>(null)
  const techCageOffRef = useRef<THREE.LineSegments>(null)
  const techRingsMainRef = useRef<THREE.Group>(null)
  const techRingsOffRef = useRef<THREE.Group>(null)
  /** 1 = subsurface dirt on (faint brown pit + wide void); 0 = tech liner fades in. */
  const dirtStyleSmoothedRef = useRef(useTrajectoryStore.getState().showSubsurfaceDirt ? 1 : 0)
  const spinTechMainRef = useRef(0)
  const spinTechOffRef = useRef(0)

  const tmpV0 = useMemo(() => new THREE.Vector3(), [])
  const tmpV1 = useMemo(() => new THREE.Vector3(), [])
  const tmpDir = useMemo(() => new THREE.Vector3(), [])
  const tmpAnchor = useMemo(() => new THREE.Vector3(), [])
  const tmpQAlign = useMemo(() => new THREE.Quaternion(), [])
  const tmpQSpin = useMemo(() => new THREE.Quaternion(), [])
  const tmpY = useMemo(() => new THREE.Vector3(0, 1, 0), [])

  const wallGeom = useMemo(() => {
    const g = new THREE.CylinderGeometry(PIT_WALL_TOP_R, PIT_WALL_BOT_R, PIT_DEPTH_M, 48, 10, true)
    applyPitWallDirtGradient(g, darkMode, PIT_DEPTH_M)
    return g
  }, [darkMode])
  /** Outer dirt plug only (inner radius leaves open shaft for void + drill). */
  const floorRingGeom = useMemo(() => new THREE.RingGeometry(FLOOR_RING_INNER, 1, 48), [])
  const rimGeom = useMemo(() => new THREE.RingGeometry(0.97, 1.02, 56), [])
  const voidShaftGeom = useMemo(() => new THREE.CylinderGeometry(1, 1, VOID_DEPTH_M, 36, 1, true), [])
  const voidCapGeom = useMemo(() => new THREE.CircleGeometry(1, 40), [])

  const wallMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.94,
        metalness: 0.02,
        side: THREE.DoubleSide,
        flatShading: false,
        transparent: true,
        opacity: 1,
        depthWrite: true,
      }),
    [],
  )
  const floorMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: darkMode ? '#0a0806' : '#14100c',
        roughness: 0.99,
        metalness: 0,
        transparent: true,
        opacity: 1,
        depthWrite: true,
      }),
    [darkMode],
  )
  const rimMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: darkMode ? '#5c4a3a' : '#7a5c45',
        roughness: 0.88,
        metalness: 0.04,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 1,
        depthWrite: true,
      }),
    [darkMode],
  )

  const voidMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: darkMode ? '#020617' : '#0f172a',
        toneMapped: false,
        depthWrite: true,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 1,
      }),
    [darkMode],
  )

  const voidCapMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: darkMode ? '#010409' : '#0c1220',
        toneMapped: false,
        depthWrite: true,
        transparent: true,
        opacity: 1,
      }),
    [darkMode],
  )

  const techCageGeom = useMemo(
    () => createTechCageLineGeometry(1, TECH_CAGE_HALF_LEN_M, 18, 10),
    [],
  )
  const techCageMat = useMemo(
    () =>
      new THREE.LineBasicMaterial({
        color: darkMode ? '#7dd3fc' : '#0284c7',
        transparent: true,
        opacity: 0,
        depthWrite: false,
        toneMapped: false,
        blending: THREE.AdditiveBlending,
      }),
    [darkMode],
  )
  const techRingMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: darkMode ? '#082f49' : '#e0f2fe',
        emissive: darkMode ? '#22d3ee' : '#0369a1',
        emissiveIntensity: darkMode ? 1.05 : 0.55,
        metalness: 0.92,
        roughness: 0.18,
        transparent: true,
        opacity: 0,
        toneMapped: false,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    [darkMode],
  )

  const techRingGeoms = useMemo(() => {
    const thin = 0.028
    const major = 1
    return [
      new THREE.TorusGeometry(major, thin, 10, 64),
      new THREE.TorusGeometry(major, thin * 0.85, 10, 64),
      new THREE.TorusGeometry(major, thin * 0.75, 10, 56),
      new THREE.TorusGeometry(major, thin * 0.65, 10, 48),
      new THREE.TorusGeometry(major, thin * 0.55, 10, 48),
      new THREE.TorusGeometry(major, thin * 0.45, 10, 40),
    ]
  }, [])

  const drillMainBuild = useMemo(() => {
    if (!mainTrajectory?.points?.[0]) return null
    const pts = trajectoryToVectors(mainTrajectory)
    const p0 = pts[0]!
    const p1 = pts[1]
    return buildDrillGlimpseTube(p0, p1, darkMode)
  }, [mainTrajectory, darkMode])

  const drillOffBuild = useMemo(() => {
    const p0o = offsetTrajectory?.points?.[0]
    if (!p0o) return null
    const pts = trajectoryToVectors(offsetTrajectory!)
    const p1 = pts[1]
    return buildDrillGlimpseTube(
      new THREE.Vector3(p0o.x, p0o.y, p0o.z),
      p1 ? new THREE.Vector3(p1.x, p1.y, p1.z) : undefined,
      darkMode,
    )
  }, [offsetTrajectory, darkMode])

  useEffect(() => {
    return () => {
      wallGeom.dispose()
      floorRingGeom.dispose()
      rimGeom.dispose()
      voidShaftGeom.dispose()
      voidCapGeom.dispose()
      wallMat.dispose()
      floorMat.dispose()
      rimMat.dispose()
      voidMat.dispose()
      voidCapMat.dispose()
      techCageGeom.dispose()
      techCageMat.dispose()
      techRingMat.dispose()
      for (const g of techRingGeoms) g.dispose()
      drillMainBuild?.geom.dispose()
      drillMainBuild?.mat.dispose()
      drillOffBuild?.geom.dispose()
      drillOffBuild?.mat.dispose()
    }
  }, [
    wallGeom,
    floorRingGeom,
    rimGeom,
    voidShaftGeom,
    voidCapGeom,
    wallMat,
    floorMat,
    rimMat,
    voidMat,
    voidCapMat,
    techCageGeom,
    techCageMat,
    techRingMat,
    techRingGeoms,
    drillMainBuild,
    drillOffBuild,
  ])

  useFrame((_, dt) => {
    const dirtTarget = showSubsurfaceDirt ? 1 : 0
    dirtStyleSmoothedRef.current = THREE.MathUtils.damp(dirtStyleSmoothedRef.current, dirtTarget, 4.8, dt)
    const d = dirtStyleSmoothedRef.current
    const tech = 1 - d

    wallMat.opacity = THREE.MathUtils.clamp(d * 0.42, 0, 1)
    floorMat.opacity = THREE.MathUtils.clamp(d * 0.52, 0, 1)
    rimMat.opacity = THREE.MathUtils.clamp(d * 0.36, 0, 1)
    const dirtWrite = d > 0.035
    wallMat.depthWrite = dirtWrite
    floorMat.depthWrite = dirtWrite
    rimMat.depthWrite = dirtWrite

    voidMat.opacity = THREE.MathUtils.lerp(0.82, 1, d)
    voidCapMat.opacity = THREE.MathUtils.lerp(0.84, 1, d)
    const voidWrite = d > 0.32
    voidMat.depthWrite = voidWrite
    voidCapMat.depthWrite = voidWrite

    techCageMat.opacity = THREE.MathUtils.clamp(tech * 0.9, 0, 1)
    techRingMat.opacity = THREE.MathUtils.clamp(tech * 0.94, 0, 1)
    const pulse = 1 + 0.12 * Math.sin(performance.now() * 0.0026)
    techRingMat.emissiveIntensity = (darkMode ? 1.05 : 0.55) * (1 + tech * 0.45 * pulse)

    if (drillMainBuild?.mat) {
      drillMainBuild.mat.opacity = THREE.MathUtils.lerp(0.58, 1, d)
      drillMainBuild.mat.emissiveIntensity = THREE.MathUtils.lerp(0.38, darkMode ? 0.12 : 0.08, tech)
    }
    if (drillOffBuild?.mat) {
      drillOffBuild.mat.opacity = THREE.MathUtils.lerp(0.58, 1, d)
      drillOffBuild.mat.emissiveIntensity = THREE.MathUtils.lerp(0.38, darkMode ? 0.12 : 0.08, tech)
    }

    const p0o = offsetTrajectory?.points?.[0]
    const hx = surfacePeepholeOffsetHoleX
    const hz = surfacePeepholeOffsetHoleZ
    const k = Math.min(1, dt * DAMP)
    const t0 = surfacePeepholeMainOpen ? TARGET_R : 0
    const t1 = surfacePeepholeOffsetOpen && (p0o || (hx != null && hz != null)) ? TARGET_R : 0
    r0.current += (t0 - r0.current) * k
    r1.current += (t1 - r1.current) * k

    const p0m = mainTrajectory?.points?.[0]
    const rm = r0.current
    const vr = voidRadiusBlended(rm, d)
    if (
      wallMainRef.current &&
      floorRingMainRef.current &&
      rimMainRef.current &&
      voidMainRef.current &&
      voidCapMainRef.current &&
      p0m
    ) {
      const show = rm > 0.45
      wallMainRef.current.visible = show
      floorRingMainRef.current.visible = show
      rimMainRef.current.visible = show
      voidMainRef.current.visible = show
      voidCapMainRef.current.visible = show
      if (drillMainRef.current) {
        drillMainRef.current.visible = show && drillMainBuild != null
      }

      const sy = p0m.y - PIT_DEPTH_M * 0.5 - 0.06
      wallMainRef.current.position.set(p0m.x, sy, p0m.z)
      wallMainRef.current.scale.set(rm * 0.988, 1, rm * 0.988)

      floorRingMainRef.current.position.set(p0m.x, p0m.y - PIT_DEPTH_M - 0.06, p0m.z)
      floorRingMainRef.current.rotation.x = -Math.PI / 2
      floorRingMainRef.current.scale.set(rm * 0.988, rm * 0.988, 1)

      rimMainRef.current.position.set(p0m.x, p0m.y - 0.04, p0m.z)
      rimMainRef.current.rotation.x = -Math.PI / 2
      rimMainRef.current.scale.setScalar(rm * 1.01)

      const voidY = p0m.y - VOID_DEPTH_M * 0.5 - 0.1
      voidMainRef.current.position.set(p0m.x, voidY, p0m.z)
      voidMainRef.current.scale.set(vr, 1, vr)

      voidCapMainRef.current.position.set(p0m.x, p0m.y - VOID_DEPTH_M - 0.12, p0m.z)
      voidCapMainRef.current.rotation.x = -Math.PI / 2
      voidCapMainRef.current.scale.setScalar(vr * 0.998)

      if (drillMainRef.current && drillMainBuild) {
        drillMainRef.current.position.copy(drillMainBuild.origin)
        drillMainRef.current.quaternion.identity()
      }

      if (techCageMainRef.current && techRingsMainRef.current) {
        techCageMainRef.current.visible = show && tech > 0.006
        techRingsMainRef.current.visible = show && tech > 0.006
        if (show && tech > 0.006 && mainTrajectory?.points?.[0]) {
          const p0s = mainTrajectory.points[0]!
          tmpV0.set(p0s.x, p0s.y, p0s.z)
          const p1s = mainTrajectory.points[1]
          const p1v = p1s ? tmpV1.set(p1s.x, p1s.y, p1s.z) : undefined
          placeTechAroundDrillString(
            techCageMainRef.current,
            techRingsMainRef.current,
            tmpV0,
            p1v,
            tech,
            dt,
            spinTechMainRef,
            tmpDir,
            tmpAnchor,
            tmpQAlign,
            tmpQSpin,
            tmpY,
          )
        }
      }
    } else {
      if (techCageMainRef.current) techCageMainRef.current.visible = false
      if (techRingsMainRef.current) techRingsMainRef.current.visible = false
      spinTechMainRef.current = 0
    }

    let cx: number | null = null
    let cz: number | null = null
    if (surfacePeepholeOffsetOpen) {
      if (hx != null && hz != null) {
        cx = hx
        cz = hz
      } else if (p0o) {
        cx = p0o.x
        cz = p0o.z
      }
    }
    const ro = r1.current
    const vro = voidRadiusBlended(ro, d)
    if (
      wallOffRef.current &&
      floorRingOffRef.current &&
      rimOffRef.current &&
      voidOffRef.current &&
      voidCapOffRef.current &&
      cx != null &&
      cz != null
    ) {
      const show = ro > 0.45
      wallOffRef.current.visible = show
      floorRingOffRef.current.visible = show
      rimOffRef.current.visible = show
      voidOffRef.current.visible = show
      voidCapOffRef.current.visible = show
      if (drillOffRef.current) {
        drillOffRef.current.visible = show && drillOffBuild != null
      }

      const offY = offsetHeadY(mainTrajectory, offsetTrajectory, extraPadTrajectories, hx, hz)
      const sy = offY - PIT_DEPTH_M * 0.5 - 0.06
      wallOffRef.current.position.set(cx, sy, cz)
      wallOffRef.current.scale.set(ro * 0.988, 1, ro * 0.988)

      floorRingOffRef.current.position.set(cx, offY - PIT_DEPTH_M - 0.06, cz)
      floorRingOffRef.current.rotation.x = -Math.PI / 2
      floorRingOffRef.current.scale.set(ro * 0.988, ro * 0.988, 1)

      rimOffRef.current.position.set(cx, offY - 0.04, cz)
      rimOffRef.current.rotation.x = -Math.PI / 2
      rimOffRef.current.scale.setScalar(ro * 1.01)

      const voidY = offY - VOID_DEPTH_M * 0.5 - 0.1
      voidOffRef.current.position.set(cx, voidY, cz)
      voidOffRef.current.scale.set(vro, 1, vro)

      voidCapOffRef.current.position.set(cx, offY - VOID_DEPTH_M - 0.12, cz)
      voidCapOffRef.current.rotation.x = -Math.PI / 2
      voidCapOffRef.current.scale.setScalar(vro * 0.998)

      if (drillOffRef.current && drillOffBuild) {
        drillOffRef.current.position.copy(drillOffBuild.origin)
        drillOffRef.current.quaternion.identity()
      }

      if (techCageOffRef.current && techRingsOffRef.current && offsetTrajectory?.points?.[0]) {
        techCageOffRef.current.visible = show && tech > 0.006
        techRingsOffRef.current.visible = show && tech > 0.006
        if (show && tech > 0.006) {
          const p0s = offsetTrajectory.points[0]!
          tmpV0.set(p0s.x, p0s.y, p0s.z)
          const p1s = offsetTrajectory.points[1]
          const p1v = p1s ? tmpV1.set(p1s.x, p1s.y, p1s.z) : undefined
          placeTechAroundDrillString(
            techCageOffRef.current,
            techRingsOffRef.current,
            tmpV0,
            p1v,
            tech,
            dt,
            spinTechOffRef,
            tmpDir,
            tmpAnchor,
            tmpQAlign,
            tmpQSpin,
            tmpY,
          )
        }
      }
    } else {
      if (techCageOffRef.current) techCageOffRef.current.visible = false
      if (techRingsOffRef.current) techRingsOffRef.current.visible = false
      spinTechOffRef.current = 0
    }
  })

  return (
    <group>
      <group renderOrder={1}>
        <mesh ref={wallMainRef} geometry={wallGeom} material={wallMat} castShadow receiveShadow visible={false} />
        <mesh
          ref={floorRingMainRef}
          geometry={floorRingGeom}
          material={floorMat}
          rotation={[-Math.PI / 2, 0, 0]}
          receiveShadow
          visible={false}
        />
        <mesh ref={rimMainRef} geometry={rimGeom} material={rimMat} receiveShadow visible={false} />
      </group>
      <mesh ref={voidMainRef} geometry={voidShaftGeom} material={voidMat} renderOrder={2} visible={false} />
      <mesh ref={voidCapMainRef} geometry={voidCapGeom} material={voidCapMat} renderOrder={2} visible={false} />
      {drillMainBuild && (
        <mesh
          ref={drillMainRef}
          geometry={drillMainBuild.geom}
          material={drillMainBuild.mat}
          castShadow
          receiveShadow
          renderOrder={3}
          visible={false}
        />
      )}
      <lineSegments
        ref={techCageMainRef}
        geometry={techCageGeom}
        material={techCageMat}
        frustumCulled={false}
        renderOrder={6}
        visible={false}
      />
      <group ref={techRingsMainRef} renderOrder={6} visible={false}>
        {techRingGeoms.map((g, i) => (
          <mesh key={i} geometry={g} material={techRingMat} />
        ))}
      </group>
      <group renderOrder={1}>
        <mesh ref={wallOffRef} geometry={wallGeom} material={wallMat} castShadow receiveShadow visible={false} />
        <mesh
          ref={floorRingOffRef}
          geometry={floorRingGeom}
          material={floorMat}
          rotation={[-Math.PI / 2, 0, 0]}
          receiveShadow
          visible={false}
        />
        <mesh ref={rimOffRef} geometry={rimGeom} material={rimMat} receiveShadow visible={false} />
      </group>
      <mesh ref={voidOffRef} geometry={voidShaftGeom} material={voidMat} renderOrder={2} visible={false} />
      <mesh ref={voidCapOffRef} geometry={voidCapGeom} material={voidCapMat} renderOrder={2} visible={false} />
      {drillOffBuild && (
        <mesh
          ref={drillOffRef}
          geometry={drillOffBuild.geom}
          material={drillOffBuild.mat}
          castShadow
          receiveShadow
          renderOrder={3}
          visible={false}
        />
      )}
      <lineSegments
        ref={techCageOffRef}
        geometry={techCageGeom}
        material={techCageMat}
        frustumCulled={false}
        renderOrder={6}
        visible={false}
      />
      <group ref={techRingsOffRef} renderOrder={6} visible={false}>
        {techRingGeoms.map((g, i) => (
          <mesh key={`off-${i}`} geometry={g} material={techRingMat} />
        ))}
      </group>
    </group>
  )
}
