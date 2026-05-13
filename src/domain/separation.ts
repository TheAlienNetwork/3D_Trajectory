import * as THREE from 'three'

function distPointSegment(
  p: THREE.Vector3,
  a: THREE.Vector3,
  b: THREE.Vector3,
): number {
  const ab = new THREE.Vector3().subVectors(b, a)
  const ap = new THREE.Vector3().subVectors(p, a)
  const ab2 = ab.dot(ab)
  if (ab2 < 1e-18) return p.distanceTo(a)
  let t = ap.dot(ab) / ab2
  t = Math.max(0, Math.min(1, t))
  const closest = new THREE.Vector3().copy(a).addScaledVector(ab, t)
  return p.distanceTo(closest)
}

/** Dense sampling distance between two segments (stable, sufficient for visualization). */
function segmentToSegmentDistance(
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  q1: THREE.Vector3,
  q2: THREE.Vector3,
): number {
  let minD = Number.POSITIVE_INFINITY
  const steps = 16
  for (let i = 0; i <= steps; i++) {
    const p = new THREE.Vector3().lerpVectors(p1, p2, i / steps)
    for (let j = 0; j <= steps; j++) {
      const q = new THREE.Vector3().lerpVectors(q1, q2, j / steps)
      const d = p.distanceTo(q)
      if (d < minD) minD = d
    }
  }
  return minD
}

/** Minimum distance between two polylines (brute force over segments). */
export function minDistanceBetweenPolylines(
  a: THREE.Vector3[],
  b: THREE.Vector3[],
): { distance: number; segA: number; segB: number } {
  if (a.length === 0 || b.length === 0) {
    return { distance: Number.POSITIVE_INFINITY, segA: -1, segB: -1 }
  }
  if (a.length === 1 && b.length === 1) {
    return { distance: a[0].distanceTo(b[0]), segA: 0, segB: 0 }
  }

  let best = Number.POSITIVE_INFINITY
  let bestIA = 0
  let bestIB = 0

  for (let i = 0; i < a.length - 1; i++) {
    const p0 = a[i]
    const p1 = a[i + 1]
    for (let j = 0; j < b.length; j++) {
      const d = distPointSegment(b[j], p0, p1)
      if (d < best) {
        best = d
        bestIA = i
        bestIB = j
      }
    }
  }

  for (let j = 0; j < b.length - 1; j++) {
    const q0 = b[j]
    const q1 = b[j + 1]
    for (let i = 0; i < a.length; i++) {
      const d = distPointSegment(a[i], q0, q1)
      if (d < best) {
        best = d
        bestIA = i
        bestIB = j
      }
    }
  }

  for (let i = 0; i < a.length - 1; i++) {
    const p0 = a[i]
    const p1 = a[i + 1]
    for (let j = 0; j < b.length - 1; j++) {
      const q0 = b[j]
      const q1 = b[j + 1]
      const d = segmentToSegmentDistance(p0, p1, q0, q1)
      if (d < best) {
        best = d
        bestIA = i
        bestIB = j
      }
    }
  }

  return { distance: best, segA: bestIA, segB: bestIB }
}

/**
 * Center-to-center clearance vs a combined keep-out radius scaled by a safety factor.
 * margin > 0 means centerlines are farther apart than factor × (rMain + rOffset).
 */
export function c2cClearanceMarginMeters(
  minCenterDistanceM: number,
  mainRadiusM: number,
  offsetRadiusM: number,
  factor: number,
): { clearanceMarginM: number; requiredSeparationM: number } {
  const requiredSeparationM = factor * (mainRadiusM + offsetRadiusM)
  return {
    clearanceMarginM: minCenterDistanceM - requiredSeparationM,
    requiredSeparationM,
  }
}

/** Minimum 3D distance from a point to a polyline (segment-wise). */
export function minDistanceFromPointToPolyline(
  p: THREE.Vector3,
  poly: THREE.Vector3[],
): number {
  if (poly.length === 0) return Number.POSITIVE_INFINITY
  if (poly.length === 1) return p.distanceTo(poly[0])
  let best = Number.POSITIVE_INFINITY
  for (let i = 0; i < poly.length - 1; i++) {
    const d = distPointSegment(p, poly[i], poly[i + 1])
    if (d < best) best = d
  }
  return best
}
