import { useMemo, useRef, useEffect, useLayoutEffect } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { CatmullRomCurve3 } from 'three'
import * as THREE from 'three'
import { trajectoryToVectors, catmullUAtSurveyIndex, STATION_INSPECT_CURVE_U_HALF_SPAN } from '../../domain/trajectoryMath'
import {
  useTrajectoryStore,
  STATION_INSPECT_CLOSE_ANIM_MS,
  STATION_INSPECT_OPEN_ANIM_MS,
} from '../../state/trajectoryStore'

const NUM_SHARDS = 22
const U_HALF_SPAN = STATION_INSPECT_CURVE_U_HALF_SPAN
const ORBIT_RADIUS = 6.2
const EXPLODE = 4.1
const ORBIT_CARD_BIAS_M = 3.25
const SHARD_RAD_MAX = 0.11
const SHARD_RAD_MIN = 0.028
const SHARD_AX_MAX = 0.14
const SHARD_AX_MIN = 0.034
const ZOOMED_INSPECT_DISTANCE_M = 92
const HOVER_NUDGE_ZOOMED_M = 5.1

type Seg = {
  mid: THREE.Vector3
  dir: THREE.Vector3
  len: number
  quat: THREE.Quaternion
}

function frac01(v: number) {
  return v - Math.floor(v)
}

function rnd01(i: number, salt: number) {
  const x = Math.sin(i * 78.233 + salt * 19.127) * 43758.5453
  return frac01(Math.abs(x))
}

function easeOutCubic(t: number) {
  return 1 - (1 - t) ** 3
}

function smoothstep(edge0: number, edge1: number, x: number) {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1)
  return t * t * (3 - 2 * t)
}

function jarvisBlend01(): number {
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

function buildSegmentData(curve: CatmullRomCurve3, uCenter: number): Seg[] {
  const a = THREE.MathUtils.clamp(uCenter - U_HALF_SPAN, 0.002, 0.998)
  const b = THREE.MathUtils.clamp(uCenter + U_HALF_SPAN, 0.002, 0.998)
  const out: Seg[] = []
  const yAxis = new THREE.Vector3(0, 1, 0)
  for (let i = 0; i < NUM_SHARDS; i++) {
    const t0 = a + ((b - a) * i) / NUM_SHARDS
    const t1 = a + ((b - a) * (i + 1)) / NUM_SHARDS
    const p0 = curve.getPointAt(t0)
    const p1 = curve.getPointAt(t1)
    const mid = p0.clone().add(p1).multiplyScalar(0.5)
    const dir = p1.clone().sub(p0)
    const len = dir.length()
    if (len < 1e-5) continue
    dir.normalize()
    const quat = new THREE.Quaternion().setFromUnitVectors(yAxis, dir)
    out.push({ mid, dir, len, quat })
  }
  return out
}

function scatterOffset(
  i: number,
  viewR: THREE.Vector3,
  viewU: THREE.Vector3,
  stackDir: THREE.Vector3,
  blowT: number,
): THREE.Vector3 {
  const a = rnd01(i, 1) * Math.PI * 2
  const rad = (1.05 + rnd01(i, 2) * 2.85) * blowT
  const axial = (rnd01(i, 3) - 0.5) * 1.85 * blowT
  return viewR
    .clone()
    .multiplyScalar(Math.cos(a) * rad)
    .add(viewU.clone().multiplyScalar(Math.sin(a) * rad * 0.92))
    .add(stackDir.clone().multiplyScalar(axial))
}

/**
 * Jarvis-style inspect on the **focused** survey station: small blueprint shards open from the true
 * polyline knot (Catmull u matched to the clicked station), drill string splits aside, then eases closed.
 */
export function StationInspectBlueprintFx() {
  const { camera, gl } = useThree()
  const open = useTrajectoryStore((s) => s.stationArInspectOpen)
  const closeUntil = useTrajectoryStore((s) => s.stationInspectCloseAnimUntil)
  const openedAt = useTrajectoryStore((s) => s.stationInspectOpenedAt)
  const focusedIdx = useTrajectoryStore((s) => s.focusedStationIndex)
  const mainT = useTrajectoryStore((s) => s.mainTrajectory)
  const darkMode = useTrajectoryStore((s) => s.darkMode)

  const groupRefs = useRef<(THREE.Group | null)[]>([])
  const hoverIdx = useRef(-1)
  /** 0→1 when any shard is hovered (zoomed); eases in/out for smoother drift. */
  const hoverBlend = useRef(0)
  const nudge = useRef<THREE.Vector3[]>([])

  const boxGeom = useMemo(() => new THREE.BoxGeometry(1, 1, 1), [])
  const edgeGeom = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), [])

  const { anchor, uCenter, segs } = useMemo(() => {
    if (!mainT || mainT.points.length < 2) {
      return {
        anchor: new THREE.Vector3(),
        uCenter: 0.5,
        segs: [] as Seg[],
      }
    }
    const pts = trajectoryToVectors(mainT)
    const curve = new CatmullRomCurve3(pts, false, 'catmullrom', 0.18)
    const st = THREE.MathUtils.clamp(focusedIdx, 0, pts.length - 1)
    const { u, anchor } = catmullUAtSurveyIndex(pts, st, 0.18)
    const segs = buildSegmentData(curve, u)
    return { anchor, uCenter: u, segs }
  }, [mainT, focusedIdx])

  useLayoutEffect(() => {
    nudge.current = segs.map(() => new THREE.Vector3())
  }, [segs])

  const fillMat = useMemo(
    () =>
      new THREE.MeshPhysicalMaterial({
        color: darkMode ? '#64748b' : '#94a3b8',
        emissive: darkMode ? '#38bdf8' : '#0ea5e9',
        emissiveIntensity: darkMode ? 0.38 : 0.26,
        metalness: 0.55,
        roughness: 0.4,
        transparent: true,
        opacity: darkMode ? 0.58 : 0.5,
        depthWrite: false,
        depthTest: false,
        toneMapped: false,
        side: THREE.DoubleSide,
      }),
    [darkMode],
  )

  const wireMat = useMemo(
    () =>
      new THREE.LineBasicMaterial({
        color: darkMode ? '#e0f2fe' : '#0369a1',
        transparent: true,
        opacity: darkMode ? 0.95 : 0.9,
        depthWrite: false,
        depthTest: false,
        toneMapped: false,
      }),
    [darkMode],
  )

  const tumbleScratch = useMemo(() => new THREE.Quaternion(), [])
  const eulerScratch = useRef(new THREE.Euler())

  const animActive = open || (closeUntil != null && Date.now() < closeUntil)

  useFrame((state, dt) => {
    const j = jarvisBlend01()
    const st = useTrajectoryStore.getState()
    const animActiveNow =
      st.stationArInspectOpen ||
      (st.stationInspectCloseAnimUntil != null && Date.now() < st.stationInspectCloseAnimUntil)

    if (!animActiveNow || segs.length === 0) return

    const jarvis = j
    const blowT = jarvis * jarvis
    const tSec = (Date.now() - openedAt) / 1000
    const camDist = camera.position.distanceTo(anchor)
    const zoomed = camDist < ZOOMED_INSPECT_DISTANCE_M

    const midSeg = segs[Math.floor(segs.length * 0.5)]!
    const stackDir = midSeg.dir.clone()

    const orbitBlend = smoothstep(0.32, 1.08, tSec) * jarvis
    const orbitT = tSec * 0.19

    const up = new THREE.Vector3(0, 1, 0)
    const nList = nudge.current

    const hoverWant = zoomed && hoverIdx.current >= 0 ? 1 : 0
    hoverBlend.current = THREE.MathUtils.damp(hoverBlend.current, hoverWant, 0.62, dt)

    const toCam = camera.position.clone().sub(anchor)
    const toCamLen = toCam.length()
    const orbitCenter = new THREE.Vector3()
    let viewR = new THREE.Vector3()
    let viewU = new THREE.Vector3()
    if (toCamLen > 1e-4) {
      toCam.multiplyScalar(1 / toCamLen)
      orbitCenter.copy(anchor).add(toCam.clone().multiplyScalar(ORBIT_CARD_BIAS_M))
      viewR.crossVectors(up, toCam)
      if (viewR.lengthSq() < 1e-6) viewR.crossVectors(new THREE.Vector3(1, 0, 0), toCam)
      viewR.normalize()
      viewU.crossVectors(toCam, viewR).normalize()
    } else {
      orbitCenter.copy(anchor)
      viewR.crossVectors(up, stackDir)
      if (viewR.lengthSq() < 1e-6) viewR.set(1, 0, 0)
      viewR.normalize()
      viewU.crossVectors(stackDir, viewR).normalize()
    }

    for (let i = 0; i < segs.length; i++) {
      const g = groupRefs.current[i]
      if (!g) continue
      const s = segs[i]!

      let side = new THREE.Vector3().crossVectors(s.dir, up)
      if (side.lengthSq() < 1e-6) side = new THREE.Vector3().crossVectors(s.dir, new THREE.Vector3(1, 0, 0))
      side.normalize()
      const bi = new THREE.Vector3().crossVectors(s.dir, side).normalize()

      let out = camera.position.clone().sub(orbitCenter)
      out.addScaledVector(stackDir, -out.dot(stackDir))
      if (out.lengthSq() < 1e-4) out.copy(viewR)
      out.normalize()

      const burstMag = EXPLODE * blowT * (0.55 + rnd01(i, 4) * 0.4)
      const burst = out.clone().multiplyScalar(burstMag)

      const phase = i * 0.51 + orbitT * 0.48
      const ringR = ORBIT_RADIUS * orbitBlend * blowT
      const orbitVec = viewR
        .clone()
        .multiplyScalar(Math.cos(phase) * ringR)
        .add(viewU.clone().multiplyScalar(Math.sin(phase) * ringR * 0.86))

      const lift = up
        .clone()
        .multiplyScalar((0.28 + rnd01(i, 5) * 0.42) * Math.sin(orbitT * 0.88 + i * 0.27) * orbitBlend * blowT)

      const scatter = scatterOffset(i, viewR, viewU, stackDir, blowT)
      const exploded = orbitCenter.clone().add(burst).add(orbitVec).add(lift).add(scatter)

      const stack = (i - (segs.length - 1) * 0.5) * 0.11
      const collapsed = anchor.clone().add(stackDir.clone().multiplyScalar(stack))

      const pos = collapsed.clone().lerp(exploded, blowT)

      const nk = nList[i] ?? new THREE.Vector3()
      if (!nList[i]) nList[i] = nk

      let target = new THREE.Vector3(0, 0, 0)
      if (zoomed && hoverIdx.current === i) {
        const hb = hoverBlend.current
        const toH = camera.position.clone().sub(pos).normalize()
        toH.addScaledVector(s.dir, -toH.dot(s.dir))
        if (toH.lengthSq() < 1e-5) toH.copy(side)
        else toH.normalize()
        const swirl = bi.clone().multiplyScalar(Math.sin(state.clock.elapsedTime * 0.38 + i) * 0.22 * hb)
        target.copy(toH).add(swirl).normalize().multiplyScalar(HOVER_NUDGE_ZOOMED_M * hb)
      }

      const nudgeLambda = 0.68
      nk.x = THREE.MathUtils.damp(nk.x, target.x, nudgeLambda, dt)
      nk.y = THREE.MathUtils.damp(nk.y, target.y, nudgeLambda, dt)
      nk.z = THREE.MathUtils.damp(nk.z, target.z, nudgeLambda, dt)

      pos.add(nk)
      g.position.copy(pos)

      const wx = (rnd01(i, 6) - 0.5) * 2
      const wy = (rnd01(i, 7) - 0.5) * 2
      const wz = (rnd01(i, 8) - 0.5) * 2
      const spin = (0.14 + rnd01(i, 9) * 0.12) * blowT * orbitBlend
      const euler = eulerScratch.current
      euler.set(state.clock.elapsedTime * spin * wx, state.clock.elapsedTime * spin * wy, state.clock.elapsedTime * spin * 0.55 * wz)
      tumbleScratch.setFromEuler(euler)
      g.quaternion.copy(s.quat).multiply(tumbleScratch)

      const wobble = 1 + 0.04 * Math.sin(state.clock.elapsedTime * 1.9 + i)
      const rad = (SHARD_RAD_MIN + (SHARD_RAD_MAX - SHARD_RAD_MIN) * blowT) * wobble
      const ax = (SHARD_AX_MIN + (SHARD_AX_MAX - SHARD_AX_MIN) * blowT) * wobble * (0.85 + rnd01(i, 10) * 0.35)
      g.scale.set(rad * (0.75 + rnd01(i, 11) * 0.5), ax, rad * (0.7 + rnd01(i, 12) * 0.45))
    }

    const baseFillEm = darkMode ? 0.38 : 0.26
    const breathe = 1 + 0.05 * Math.sin(state.clock.elapsedTime * 1.22 + jarvis * 2.4)
    fillMat.emissiveIntensity = baseFillEm * (1 + jarvis * 0.22 * breathe)
    wireMat.opacity = (darkMode ? 0.95 : 0.9) * (0.9 + jarvis * 0.1 * (1 + 0.045 * Math.sin(state.clock.elapsedTime * 2.05)))
  })

  useEffect(() => {
    return () => {
      boxGeom.dispose()
      edgeGeom.dispose()
      fillMat.dispose()
      wireMat.dispose()
    }
  }, [boxGeom, edgeGeom, fillMat, wireMat])

  if (!animActive || segs.length === 0) return null

  return (
    <group renderOrder={24}>
      {segs.map((_, i) => (
        <group
          key={`bp-${focusedIdx}-${i}-${uCenter.toFixed(4)}`}
          ref={(r) => {
            groupRefs.current[i] = r
          }}
        >
          <mesh
            geometry={boxGeom}
            material={fillMat}
            renderOrder={24}
            onPointerEnter={(e) => {
              e.stopPropagation()
              hoverIdx.current = i
              gl.domElement.style.cursor = 'pointer'
            }}
            onPointerLeave={(e) => {
              e.stopPropagation()
              if (hoverIdx.current === i) hoverIdx.current = -1
              gl.domElement.style.cursor = 'auto'
            }}
          />
          <lineSegments
            geometry={edgeGeom}
            material={wireMat}
            renderOrder={25}
            onPointerEnter={(e) => {
              e.stopPropagation()
              hoverIdx.current = i
              gl.domElement.style.cursor = 'pointer'
            }}
            onPointerLeave={(e) => {
              e.stopPropagation()
              if (hoverIdx.current === i) hoverIdx.current = -1
              gl.domElement.style.cursor = 'auto'
            }}
          />
        </group>
      ))}
    </group>
  )
}
