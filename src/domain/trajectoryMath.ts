import { CatmullRomCurve3 } from 'three'
import * as THREE from 'three'
import type { SurveyStation, TrajectoryResult } from './surveyTypes'

const D2R = Math.PI / 180

function deg2rad(d: number) {
  return d * D2R
}

/**
 * Minimum curvature dogleg between two stations (industry-standard cosine rule).
 * Angles in degrees; returns incremental N, E, TVD (TVD positive downward).
 */
export function minimumCurvatureDelta(
  md1: number,
  inc1: number,
  azi1: number,
  md2: number,
  inc2: number,
  azi2: number,
): { dN: number; dE: number; dTVD: number; dMd: number } {
  const dMd = md2 - md1
  if (dMd <= 0) return { dN: 0, dE: 0, dTVD: 0, dMd: 0 }

  const I1 = deg2rad(inc1)
  const A1 = deg2rad(azi1)
  const I2 = deg2rad(inc2)
  const A2 = deg2rad(azi2)

  const cosDL = Math.sin(I1) * Math.sin(I2) * Math.cos(A2 - A1) + Math.cos(I1) * Math.cos(I2)
  const DL = Math.acos(Math.min(1, Math.max(-1, cosDL)))
  const ratioFactor = DL < 1e-8 ? 1 : (2 / DL) * Math.tan(DL / 2)

  const dN = (dMd / 2) * (Math.sin(I1) * Math.cos(A1) + Math.sin(I2) * Math.cos(A2)) * ratioFactor
  const dE = (dMd / 2) * (Math.sin(I1) * Math.sin(A1) + Math.sin(I2) * Math.sin(A2)) * ratioFactor
  const dTVD = (dMd / 2) * (Math.cos(I1) + Math.cos(I2)) * ratioFactor

  return { dN, dE, dTVD, dMd }
}

/** Straight-line segment along first station direction from MD=0 to first station MD. */
function straightFromSurfaceToFirst(station: SurveyStation): { dN: number; dE: number; dTVD: number } {
  const md = station.md
  if (md <= 0) return { dN: 0, dE: 0, dTVD: 0 }
  const I = deg2rad(station.inc)
  const A = deg2rad(station.azi)
  return {
    dN: md * Math.sin(I) * Math.cos(A),
    dE: md * Math.sin(I) * Math.sin(A),
    dTVD: md * Math.cos(I),
  }
}

/**
 * Build 3D polyline at survey stations using minimum curvature between stations.
 * Scene: X = East (m), Y = up (m), Z = North (m). TVD positive down → vertex y = -TVD.
 */
export function buildTrajectoryPolyline(stations: SurveyStation[]): TrajectoryResult | null {
  if (stations.length === 0) return null

  const sorted = [...stations].sort((a, b) => a.md - b.md)
  const n = sorted.length
  let N = 0
  let E = 0
  let TVD = 0

  const points: THREE.Vector3[] = []
  const cumulativeMd: number[] = []

  const first = sorted[0]
  if (first.md > 0) {
    const s = straightFromSurfaceToFirst(first)
    N += s.dN
    E += s.dE
    TVD += s.dTVD
  }
  points.push(new THREE.Vector3(E, -TVD, N))
  cumulativeMd.push(first.md)

  for (let i = 0; i < n - 1; i++) {
    const a = sorted[i]
    const b = sorted[i + 1]
    const d = minimumCurvatureDelta(a.md, a.inc, a.azi, b.md, b.inc, b.azi)
    N += d.dN
    E += d.dE
    TVD += d.dTVD
    points.push(new THREE.Vector3(E, -TVD, N))
    cumulativeMd.push(b.md)
  }

  const tangents: THREE.Vector3[] = []
  for (let i = 0; i < points.length; i++) {
    if (i === 0 && points.length > 1) {
      tangents.push(points[1].clone().sub(points[0]).normalize())
    } else if (i === points.length - 1) {
      tangents.push(points[i].clone().sub(points[i - 1]).normalize())
    } else {
      tangents.push(points[i + 1].clone().sub(points[i - 1]).normalize())
    }
  }

  return {
    points: points.map((p) => ({ x: p.x, y: p.y, z: p.z })),
    tangents: tangents.map((p) => ({ x: p.x, y: p.y, z: p.z })),
    cumulativeMd,
  }
}

/** Shift entire offset-well polyline in East (X) and North (Z) for pad / twin-well layout. */
export function translateTrajectoryResult(tr: TrajectoryResult, dEastM: number, dNorthM: number): TrajectoryResult {
  return {
    points: tr.points.map((p) => ({ x: p.x + dEastM, y: p.y, z: p.z + dNorthM })),
    tangents: tr.tangents.map((t) => ({ x: t.x, y: t.y, z: t.z })),
    cumulativeMd: [...tr.cumulativeMd],
  }
}

export function trajectoryToVectors(result: TrajectoryResult): THREE.Vector3[] {
  return result.points.map((p) => new THREE.Vector3(p.x, p.y, p.z))
}

/**
 * Catmull–Rom curve parameter u is **not** `stationIndex / (n-1)` for arc-length; find u so
 * `curve.getPointAt(u)` is closest to the survey polyline vertex at `stationIndex` (orb / table row).
 * Use the same tension as drill/shard curves (0.18) so cuts and FX line up.
 *
 * `STATION_INSPECT_CURVE_U_HALF_SPAN`: half-span in Catmull **u** for station-inspect shards; the drill
 * string gap uses this (plus clearance) so the tube does not show inside the shard band.
 */
export const STATION_INSPECT_CURVE_U_HALF_SPAN = 0.032

export function catmullUAtSurveyIndex(
  points: THREE.Vector3[],
  stationIndex: number,
  tension = 0.18,
): { u: number; anchor: THREE.Vector3 } {
  const nP = points.length
  const anchor = points[THREE.MathUtils.clamp(stationIndex, 0, Math.max(0, nP - 1))]!.clone()
  if (nP < 2) return { u: 0.5, anchor }
  const curve = new CatmullRomCurve3(points, false, 'catmullrom', tension)
  const coarse = 72
  let bestU = 0.5
  let bestD = Infinity
  for (let i = 0; i <= coarse; i++) {
    const u = i / coarse
    const d = curve.getPointAt(u).distanceToSquared(anchor)
    if (d < bestD) {
      bestD = d
      bestU = u
    }
  }
  const refine = 28
  const span = 1 / coarse
  const denom = Math.max(1, refine - 1)
  for (let k = 0; k < refine; k++) {
    const u = THREE.MathUtils.clamp(bestU + ((k / denom) * 2 - 1) * span * 0.55, 0.001, 0.999)
    const d = curve.getPointAt(u).distanceToSquared(anchor)
    if (d < bestD) {
      bestD = d
      bestU = u
    }
  }
  return { u: bestU, anchor }
}
