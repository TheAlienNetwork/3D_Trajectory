import * as THREE from 'three'
import { minDistanceBetweenPolylines } from '../../domain/separation'
import type { TrajectoryResult } from '../../domain/surveyTypes'

function toPoly(tr: TrajectoryResult | null): THREE.Vector3[] {
  if (!tr?.points?.length) return []
  return tr.points.map((p) => new THREE.Vector3(p.x, p.y, p.z))
}

export type ClosestWellResult = {
  name: string
  distanceM: number
}

/**
 * Minimum 3D centerline distance from main bore to offset / pad offset polylines (same logic as separation readout).
 */
export function getClosestOffsetOrPadToMain(
  mainT: TrajectoryResult | null,
  offsetT: TrajectoryResult | null,
  offsetName: string,
  extras: { name: string; trajectory: TrajectoryResult | null }[],
): ClosestWellResult | null {
  const mainPts = toPoly(mainT)
  if (mainPts.length < 2) return null
  const candidates: { name: string; poly: THREE.Vector3[] }[] = []
  const offPoly = toPoly(offsetT)
  if (offPoly.length > 1) candidates.push({ name: offsetName || 'Offset', poly: offPoly })
  for (const b of extras) {
    const poly = toPoly(b.trajectory)
    if (poly.length > 1) candidates.push({ name: b.name, poly })
  }
  if (candidates.length === 0) return null
  let bestD = Number.POSITIVE_INFINITY
  let bestName = ''
  for (const c of candidates) {
    const r = minDistanceBetweenPolylines(mainPts, c.poly)
    if (Number.isFinite(r.distance) && r.distance < bestD) {
      bestD = r.distance
      bestName = c.name
    }
  }
  if (!Number.isFinite(bestD)) return null
  return { name: bestName, distanceM: bestD }
}
