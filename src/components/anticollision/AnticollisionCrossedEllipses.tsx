import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { trajectoryToVectors } from '../../domain/trajectoryMath'
import type { TrajectoryResult } from '../../domain/surveyTypes'
import { useTrajectoryStore } from '../../state/trajectoryStore'

/** Wireframe “crossed ellipses” (three orthogonal tori) at each anticollision station. */
export function AnticollisionCrossedEllipses({
  trajectory,
  clearanceStress01 = 0,
}: {
  trajectory: TrajectoryResult
  clearanceStress01?: number
}) {
  const show = useTrajectoryStore((s) => s.showAnticollision)
  const darkMode = useTrajectoryStore((s) => s.darkMode)
  const sigmaE = useTrajectoryStore((s) => s.sigmaEastM)
  const sigmaN = useTrajectoryStore((s) => s.sigmaNorthM)
  const sigmaD = useTrajectoryStore((s) => s.sigmaDownM)
  const c2c = useTrajectoryStore((s) => Math.max(0.25, s.c2cSeparationFactor))
  const everyN = useTrajectoryStore((s) => Math.max(1, Math.floor(s.ellipsoidEveryN)))

  const items = useMemo(() => {
    const pts = trajectoryToVectors(trajectory)
    const out: { key: string; position: THREE.Vector3; sx: number; sy: number; sz: number }[] = []
    for (let i = 0; i < pts.length; i += everyN) {
      const sx = sigmaE * c2c
      const sy = sigmaD * c2c
      const sz = sigmaN * c2c
      out.push({
        key: `cross-e-${i}`,
        position: pts[i],
        sx,
        sy,
        sz,
      })
    }
    return out
  }, [trajectory, everyN, sigmaE, sigmaN, sigmaD, c2c])

  const color = darkMode ? '#fdba74' : '#9a3412'
  const baseOpacity = darkMode ? 0.5 : 0.42
  const stress = THREE.MathUtils.clamp(clearanceStress01, 0, 1)

  const material = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color,
        wireframe: true,
        transparent: true,
        opacity: baseOpacity,
        depthWrite: false,
        toneMapped: false,
      }),
    [color, baseOpacity],
  )

  const baseRef = useRef(baseOpacity)
  baseRef.current = baseOpacity

  useFrame((state) => {
    const t = state.clock.elapsedTime
    const pulse = 1 + stress * 0.45 * Math.sin(t * 3.1)
    material.opacity = THREE.MathUtils.clamp(baseRef.current * pulse, 0.14, 0.95)
  })

  useEffect(() => {
    return () => material.dispose()
  }, [material])

  if (!show) return null

  return (
    <group>
      {items.map((it) => (
        <group key={it.key} position={it.position}>
          {/* E–D plane (scene X–Y) */}
          <mesh rotation={[0, 0, 0]} scale={[it.sx, it.sy, 1]}>
            <torusGeometry args={[1, 0.035, 8, 40]} />
            <primitive object={material} attach="material" />
          </mesh>
          {/* E–N plane (scene X–Z) */}
          <mesh rotation={[Math.PI / 2, 0, 0]} scale={[it.sx, 1, it.sz]}>
            <torusGeometry args={[1, 0.035, 8, 40]} />
            <primitive object={material} attach="material" />
          </mesh>
          {/* D–N plane (scene Y–Z) */}
          <mesh rotation={[0, Math.PI / 2, 0]} scale={[1, it.sy, it.sz]}>
            <torusGeometry args={[1, 0.035, 8, 40]} />
            <primitive object={material} attach="material" />
          </mesh>
        </group>
      ))}
    </group>
  )
}
