import { useEffect, useMemo } from 'react'
import { CatmullRomCurve3 } from 'three'
import * as THREE from 'three'
import { trajectoryToVectors } from '../../domain/trajectoryMath'
import type { TrajectoryResult } from '../../domain/surveyTypes'
import {
  STITCHED_GROUND_GROUP_Y_M,
  SUBSURFACE_TOP_CLEARANCE_BELOW_IMAGERY_M,
  tileGridMercatorBbox,
} from '../../domain/geo'
import { maxPadKickoffSurfaceY } from '../../domain/padSurface'
import { useTrajectoryStore } from '../../state/trajectoryStore'

/** Scene Y = up; TVD down → y negative. Extend at least this far below surface. */
const MIN_DEPTH_BELOW_SURFACE_M = 2800
/** Extra meters below deepest smoothed path (curve can sag below survey vertices). */
const PADDING_BELOW_DEEPEST_M = 420
/**
 * Pad above highest kickoff so tube walls (main BHA ~2.05 m) stay inside the volume;
 * Catmull overshoot near surface is small relative to this.
 */
const DRILL_TUBE_CLEARANCE_Y_M = 2.45
/** Same clearance applied in XZ so horizontal tube extent stays inside the dirt prism. */
const DRILL_TUBE_CLEARANCE_XZ_M = DRILL_TUBE_CLEARANCE_Y_M
/** Main drill tube radius (m); floor must sit below metal for near-vertical TD. */
const DRILL_STRING_RADIUS_M = 2.15
/** Station orbs / focus ring extend slightly below the knot. */
const STATION_MARKER_BOTTOM_PAD_M = 6.5
/** Extra horizontal pad beyond curve + drill tube so plan-view path stays inside dirt border. */
const DIRT_FOOTPRINT_EXTRA_PAD_M = 26
/** Same Catmull tension as `WellboreTube` / `DrillStringTube` so dirt encloses the rendered hole. */
const SUBSURFACE_CURVE_TENSION = 0.18
/** Top of dirt: slightly below imagery / rig clash, but high enough to cover drill string. */
const CLEARANCE_BELOW_SURFACE_M = 0.35

function cornerRand(ix: number, iy: number, salt: number): number {
  let h = Math.imul(ix ^ salt, 0x9e3779b1) ^ Math.imul(iy ^ (salt * 0x517cc1b7), 0x85ebca6b)
  h ^= h >>> 16
  h = Math.imul(h, 0x7feb352d)
  h ^= h >>> 15
  return (h >>> 0) / 4294967296
}

/** Hermite 0..1 easing for value-noise grid interpolation. */
function smooth01(t: number) {
  return t * t * (3 - 2 * t)
}

/** Single octave value noise in [0,1]. */
function valueNoise2D(x: number, y: number, salt: number): number {
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const fx = smooth01(x - x0)
  const fy = smooth01(y - y0)
  const c00 = cornerRand(x0, y0, salt)
  const c10 = cornerRand(x0 + 1, y0, salt)
  const c01 = cornerRand(x0, y0 + 1, salt)
  const c11 = cornerRand(x0 + 1, y0 + 1, salt)
  const xb = c00 * (1 - fx) + c10 * fx
  const xt = c01 * (1 - fx) + c11 * fx
  return xb * (1 - fy) + xt * fy
}

function fbm2D(x: number, y: number, salt: number, octaves: number): number {
  let amp = 0.5
  let f = 1
  let sum = 0
  let norm = 0
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise2D(x * f, y * f, salt + o * 131)
    norm += amp
    amp *= 0.5
    f *= 2.05
  }
  return sum / norm
}

function clamp255(v: number) {
  return Math.max(0, Math.min(255, Math.round(v)))
}

/**
 * Loam / clay / sand / iron-oxide variation with domain warp and streaked fBM
 * (reads as bulk soil and weak bedding rather than artificial horizontal stripes).
 */
function createSoilAlbedoTexture(darkMode: boolean) {
  const w = 512
  const h = 512
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')
  if (!ctx) return new THREE.CanvasTexture(c)
  const img = ctx.createImageData(w, h)
  const salt = darkMode ? 0x2d331b : 0x6e4a22

  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const i = (py * w + px) * 4
      const nx = px / w
      const ny = py / h

      const warpX = 0.13 * (fbm2D(nx * 2.6, ny * 2.6, salt, 3) - 0.5)
      const warpY = 0.13 * (fbm2D(nx * 2.6 + 19, ny * 2.6 + 7, salt + 1, 3) - 0.5)
      const wx = nx + warpX
      const wy = ny + warpY

      const macro = fbm2D(wx * 1.55, wy * 1.55, salt, 4)
      const streak = fbm2D(wx * 4.8 + wy * 1.9, wy * 4.1 - wx * 0.35, salt + 29, 4)
      const grain = fbm2D(wx * 11, wy * 11, salt + 5, 5)
      const silt = fbm2D(wx * 26, wy * 26, salt + 41, 3)
      const calcareous = fbm2D(wx * 2.2 + streak, wy * 2.2, salt + 53, 3)

      const clayW = THREE.MathUtils.smoothstep(macro, 0.22, 0.68) * (1 - streak * 0.28)
      const sandW = THREE.MathUtils.smoothstep(streak, 0.5, 0.9) * (0.35 + grain * 0.45)
      const ironW = THREE.MathUtils.smoothstep(
        fbm2D(wx * 14, wy * 3.1 + macro * 0.6, salt + 3, 3),
        0.68,
        0.94,
      )

      const mottle = (grain * streak - 0.22) * 0.14 + silt * 0.08
      const tone = 0.42 * grain + 0.38 * macro + 0.2 * streak + mottle
      const limeLift = (calcareous - 0.5) * (darkMode ? 8 : 12)

      if (darkMode) {
        const loamR = 36 + tone * 48
        const loamG = 27 + tone * 38
        const loamB = 19 + tone * 30
        const clayR = loamR - 6 + clayW * 4
        const clayG = loamG + clayW * 10 + limeLift * 0.35
        const clayB = loamB + clayW * 8 + limeLift * 0.25
        const sandR = loamR + 18 + sandW * 22
        const sandG = loamG + 14 + sandW * 16
        const sandB = loamB + 8 + sandW * 10
        const ironR = loamR + ironW * 38
        const ironG = loamG + ironW * 12
        const ironB = loamB + ironW * 4

        let r = loamR * (1 - clayW - sandW - ironW * 0.85)
        let g = loamG * (1 - clayW - sandW - ironW * 0.85)
        let b = loamB * (1 - clayW - sandW - ironW * 0.85)
        r += clayR * clayW + sandR * sandW + ironR * ironW * 0.85
        g += clayG * clayW + sandG * sandW + ironG * ironW * 0.85
        b += clayB * clayW + sandB * sandW + ironB * ironW * 0.85

        img.data[i] = clamp255(r)
        img.data[i + 1] = clamp255(g)
        img.data[i + 2] = clamp255(b)
      } else {
        const loamR = 98 + tone * 52
        const loamG = 68 + tone * 42
        const loamB = 44 + tone * 34
        const clayR = loamR - 12 + clayW * 6 + limeLift * 0.4
        const clayG = loamG + clayW * 14 + limeLift * 0.5
        const clayB = loamB + clayW * 10 + limeLift * 0.35
        const sandR = loamR + 22 + sandW * 28
        const sandG = loamG + 18 + sandW * 22
        const sandB = loamB + 12 + sandW * 14
        const ironR = loamR + ironW * 42
        const ironG = loamG + ironW * 18
        const ironB = loamB + ironW * 6

        let r = loamR * (1 - clayW - sandW - ironW * 0.82)
        let g = loamG * (1 - clayW - sandW - ironW * 0.82)
        let b = loamB * (1 - clayW - sandW - ironW * 0.82)
        r += clayR * clayW + sandR * sandW + ironR * ironW * 0.82
        g += clayG * clayW + sandG * sandW + ironG * ironW * 0.82
        b += clayB * clayW + sandB * sandW + ironB * ironW * 0.82

        img.data[i] = clamp255(r)
        img.data[i + 1] = clamp255(g)
        img.data[i + 2] = clamp255(b)
      }
      img.data[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(2.2, 2.2)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  tex.needsUpdate = true
  return tex
}

/** Roughness variation: sandier patches rougher, clay smoother (still very matte overall). */
function createSoilRoughnessMapTexture() {
  const w = 256
  const h = 256
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')
  if (!ctx) return new THREE.CanvasTexture(c)
  const img = ctx.createImageData(w, h)
  const salt = 0x71a4c02e

  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const i = (py * w + px) * 4
      const nx = px / w
      const ny = py / h
      const wx = nx + 0.1 * (fbm2D(nx * 2.4, ny * 2.4, salt, 3) - 0.5)
      const wy = ny + 0.1 * (fbm2D(nx * 2.4 + 11, ny * 2.4 + 3, salt + 1, 3) - 0.5)
      const macro = fbm2D(wx * 1.4, wy * 1.4, salt, 3)
      const streak = fbm2D(wx * 5 + wy * 1.7, wy * 3.8, salt + 17, 3)
      const sandHint = THREE.MathUtils.smoothstep(streak, 0.45, 0.88) * 0.55 + macro * 0.25
      const v = 0.58 + sandHint * 0.38 + (fbm2D(wx * 18, wy * 18, salt + 31, 2) - 0.5) * 0.08
      const g = clamp255(v * 255)
      img.data[i] = g
      img.data[i + 1] = g
      img.data[i + 2] = g
      img.data[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(2.2, 2.2)
  tex.colorSpace = THREE.NoColorSpace
  tex.needsUpdate = true
  return tex
}

function createSoilBumpTexture() {
  const w = 256
  const h = 256
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')
  if (!ctx) return new THREE.CanvasTexture(c)
  const img = ctx.createImageData(w, h)
  const salt = 0x5c0f1a9d

  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const i = (py * w + px) * 4
      const nx = px / w
      const ny = py / h
      const wx = nx + 0.09 * (fbm2D(nx * 2.5, ny * 2.5, salt, 3) - 0.5)
      const wy = ny + 0.09 * (fbm2D(nx * 2.5 + 13, ny * 2.5 + 5, salt + 1, 3) - 0.5)
      const fine = fbm2D(wx * 26, wy * 26, salt, 4)
      const med = fbm2D(wx * 6.5, wy * 6.5, salt + 7, 4)
      const streak = fbm2D(wx * 12 + wy * 2.2, wy * 5.5, salt + 23, 3) * 0.22
      const n = 0.42 * fine + 0.48 * med + streak
      const v = clamp255(n * 255)
      img.data[i] = v
      img.data[i + 1] = v
      img.data[i + 2] = v
      img.data[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(3.0, 3.0)
  tex.colorSpace = THREE.NoColorSpace
  tex.needsUpdate = true
  return tex
}

/**
 * Deepest Y along the **smoothed** Catmull path (matches rendered drill / wellbore), not just polyline knots.
 * Prevents the last TD station (and tube shell) from sitting on/through the dirt prism bottom cap.
 */
function minYOnTrajectorySmoothed(t: TrajectoryResult | null): number | null {
  if (!t?.points?.length) return null
  const pts = trajectoryToVectors(t)
  let m = Number.POSITIVE_INFINITY
  for (const p of pts) m = Math.min(m, p.y)
  if (pts.length < 2) return Number.isFinite(m) ? m : null
  const curve = new CatmullRomCurve3(pts, false, 'catmullrom', SUBSURFACE_CURVE_TENSION)
  const n = Math.max(120, (pts.length - 1) * 48)
  for (let i = 0; i <= n; i++) {
    const p = curve.getPointAt(i / n)
    m = Math.min(m, p.y)
  }
  return Number.isFinite(m) ? m : null
}

function minYAllWells(
  main: TrajectoryResult | null,
  offset: TrajectoryResult | null,
  extras: { trajectory: TrajectoryResult | null }[],
): number | null {
  let m: number | null = null
  const consider = (v: number | null) => {
    if (v === null) return
    m = m === null ? v : Math.min(m, v)
  }
  consider(minYOnTrajectorySmoothed(main))
  consider(minYOnTrajectorySmoothed(offset))
  for (const b of extras) consider(minYOnTrajectorySmoothed(b.trajectory))
  return m
}

function maxAbsXZFromTrajectorySmoothed(t: TrajectoryResult | null): { maxAx: number; maxAz: number } {
  if (!t?.points?.length) return { maxAx: 0, maxAz: 0 }
  const pts = trajectoryToVectors(t)
  let maxAx = 0
  let maxAz = 0
  for (const p of pts) {
    maxAx = Math.max(maxAx, Math.abs(p.x))
    maxAz = Math.max(maxAz, Math.abs(p.z))
  }
  if (pts.length < 2) return { maxAx, maxAz }
  const curve = new CatmullRomCurve3(pts, false, 'catmullrom', SUBSURFACE_CURVE_TENSION)
  const n = Math.max(100, (pts.length - 1) * 44)
  for (let i = 0; i <= n; i++) {
    const p = curve.getPointAt(i / n)
    maxAx = Math.max(maxAx, Math.abs(p.x))
    maxAz = Math.max(maxAz, Math.abs(p.z))
  }
  return { maxAx, maxAz }
}

/** Half-width / half-depth so the prism contains smoothed hole path ± drill-tube pad + border margin. */
function dirtHalfExtentsXZM(
  main: TrajectoryResult | null,
  offset: TrajectoryResult | null,
  extras: { trajectory: TrajectoryResult | null }[],
  halfMapW: number,
  halfMapH: number,
): { halfW: number; halfH: number } {
  let maxAx = 0
  let maxAz = 0
  const merge = (tr: TrajectoryResult | null) => {
    const o = maxAbsXZFromTrajectorySmoothed(tr)
    maxAx = Math.max(maxAx, o.maxAx)
    maxAz = Math.max(maxAz, o.maxAz)
  }
  merge(main)
  merge(offset)
  for (const b of extras) merge(b.trajectory)
  const pad = DRILL_TUBE_CLEARANCE_XZ_M + DIRT_FOOTPRINT_EXTRA_PAD_M
  return {
    halfW: Math.max(halfMapW, maxAx + pad),
    halfH: Math.max(halfMapH, maxAz + pad),
  }
}

/**
 * Solid dirt prism: footprint is the larger of the stitched map Mercator extent and the
 * smoothed horizontal extent of all wells (plus tube + border pad) so trajectories and drill string
 * stay inside the volume; extends from above kickoff to below TD.
 */
export function SubsurfaceFormation() {
  const darkMode = useTrajectoryStore((s) => s.darkMode)
  const lat = useTrajectoryStore((s) => s.lat)
  const lon = useTrajectoryStore((s) => s.lon)
  const tileZoom = useTrajectoryStore((s) => s.tileZoom)
  const tileGrid = useTrajectoryStore((s) => s.tileGrid)
  const mainT = useTrajectoryStore((s) => s.mainTrajectory)
  const offsetT = useTrajectoryStore((s) => s.offsetTrajectory)
  const extras = useTrajectoryStore((s) => s.extraPadTrajectories)

  const odd = useMemo(() => {
    const g = Math.max(1, Math.floor(tileGrid))
    return g % 2 === 0 ? g + 1 : g
  }, [tileGrid])

  const { widthM, heightM, centerY, thicknessM } = useMemo(() => {
    const bbox = tileGridMercatorBbox(lat, lon, tileZoom, odd)
    const halfMapW = bbox.widthM * 0.5
    const halfMapH = bbox.heightM * 0.5
    const { halfW, halfH } = dirtHalfExtentsXZM(mainT, offsetT, extras, halfMapW, halfMapH)
    const widthM = halfW * 2
    const heightM = halfH * 2
    const topFromWells =
      maxPadKickoffSurfaceY(mainT, offsetT, extras) + DRILL_TUBE_CLEARANCE_Y_M - CLEARANCE_BELOW_SURFACE_M
    const imageryCeilingY = STITCHED_GROUND_GROUP_Y_M - SUBSURFACE_TOP_CLEARANCE_BELOW_IMAGERY_M
    const topY = Math.min(topFromWells, imageryCeilingY)
    const deepest = minYAllWells(mainT, offsetT, extras)
    const floorFromWells =
      deepest !== null
        ? deepest -
            PADDING_BELOW_DEEPEST_M -
            DRILL_TUBE_CLEARANCE_Y_M -
            DRILL_STRING_RADIUS_M -
            STATION_MARKER_BOTTOM_PAD_M
        : topY - MIN_DEPTH_BELOW_SURFACE_M
    const floorMinDepth = topY - MIN_DEPTH_BELOW_SURFACE_M
    const bottomY = Math.min(floorFromWells, floorMinDepth)
    const thickness = topY - bottomY
    const cy = (topY + bottomY) * 0.5
    return { widthM, heightM, centerY: cy, thicknessM: thickness }
  }, [lat, lon, tileZoom, odd, mainT, offsetT, extras])

  const soilMap = useMemo(() => createSoilAlbedoTexture(darkMode), [darkMode])
  const bumpMap = useMemo(() => createSoilBumpTexture(), [])
  const roughnessMap = useMemo(() => createSoilRoughnessMapTexture(), [])

  useEffect(() => {
    return () => {
      soilMap.dispose()
      bumpMap.dispose()
      roughnessMap.dispose()
    }
  }, [soilMap, bumpMap, roughnessMap])

  return (
    <mesh
      position={[0, centerY, 0]}
      castShadow={false}
      receiveShadow
      renderOrder={-8}
    >
      <boxGeometry args={[widthM, thicknessM, heightM]} />
      <meshPhysicalMaterial
        map={soilMap}
        bumpMap={bumpMap}
        bumpScale={darkMode ? 0.11 : 0.095}
        roughnessMap={roughnessMap}
        roughness={0.94}
        metalness={0.008}
        color="#ffffff"
        clearcoat={0}
        depthWrite
        side={THREE.DoubleSide}
        toneMapped
      />
    </mesh>
  )
}
