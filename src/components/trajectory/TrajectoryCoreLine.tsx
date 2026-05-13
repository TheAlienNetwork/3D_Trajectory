import { useMemo } from 'react'
import { Line } from '@react-three/drei'
import * as THREE from 'three'
import { CatmullRomCurve3 } from 'three'
import { trajectoryToVectors } from '../../domain/trajectoryMath'
import type { TrajectoryResult } from '../../domain/surveyTypes'
import { useTrajectoryStore } from '../../state/trajectoryStore'

/** Enough for a smooth spline read without over-sampling long surveys. */
const SAMPLES = 224

/** High-contrast gradient path along the spline (tech / HUD read). */
export function TrajectoryCoreLine({ trajectory }: { trajectory: TrajectoryResult }) {
  const darkMode = useTrajectoryStore((s) => s.darkMode)
  const { points, colors } = useMemo(() => {
    const pts = trajectoryToVectors(trajectory)
    if (pts.length < 2) return { points: [] as THREE.Vector3[], colors: [] as THREE.Color[] }
    const curve = new CatmullRomCurve3(pts, false, 'catmullrom', 0.32)
    const out: THREE.Vector3[] = []
    const cols: THREE.Color[] = []
    for (let i = 0; i <= SAMPLES; i++) {
      const t = i / SAMPLES
      out.push(curve.getPointAt(t))
      if (darkMode) {
        cols.push(new THREE.Color().setHSL(0.55 + 0.12 * t, 1, 0.38 + 0.32 * t))
      } else {
        cols.push(new THREE.Color().setHSL(0.58 + 0.06 * t, 0.75, 0.28 + 0.22 * t))
      }
    }
    return { points: out, colors: cols }
  }, [trajectory, darkMode])

  if (points.length < 2) return null

  const haloColor = darkMode ? '#67e8f9' : '#0284c7'

  return (
    <group>
      <Line
        points={points}
        color={haloColor}
        lineWidth={darkMode ? 7.2 : 6.2}
        transparent
        opacity={darkMode ? 0.11 : 0.09}
        depthWrite={false}
        toneMapped={false}
        renderOrder={0}
      />
      <Line
        points={points}
        vertexColors={colors}
        lineWidth={darkMode ? 3.1 : 2.5}
        transparent
        opacity={darkMode ? 0.97 : 0.9}
        depthWrite={false}
        toneMapped={false}
        renderOrder={1}
      />
    </group>
  )
}
