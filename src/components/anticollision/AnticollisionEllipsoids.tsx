import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { trajectoryToVectors } from '../../domain/trajectoryMath'
import type { TrajectoryResult } from '../../domain/surveyTypes'
import { useTrajectoryStore } from '../../state/trajectoryStore'

export function AnticollisionEllipsoids({
  trajectory,
  well,
  clearanceStress01 = 0,
}: {
  trajectory: TrajectoryResult
  well: 'main' | 'offset'
  /** 0 = calm, 1 = tight clearance → stronger wire pulse. */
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
    const out: { key: string; position: THREE.Vector3; scale: THREE.Vector3 }[] = []
    for (let i = 0; i < pts.length; i += everyN) {
      out.push({
        key: `${well}-e-${i}`,
        position: pts[i],
        scale: new THREE.Vector3(sigmaE * c2c, sigmaD * c2c, sigmaN * c2c),
      })
    }
    return out
  }, [trajectory, everyN, sigmaE, sigmaN, sigmaD, c2c, well])

  const color = well === 'main' ? (darkMode ? '#c4b5fd' : '#0369a1') : darkMode ? '#fdba74' : '#b45309'
  const baseOpacity = darkMode ? 0.52 : 0.44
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
    const pulse = 1 + stress * 0.38 * Math.sin(t * 2.8)
    material.opacity = THREE.MathUtils.clamp(baseRef.current * pulse, 0.12, 0.95)
  })

  useEffect(() => {
    return () => material.dispose()
  }, [material])

  if (!show) return null

  return (
    <group>
      {items.map((it) => (
        <mesh key={it.key} position={it.position} scale={it.scale}>
          <sphereGeometry args={[1, 20, 14]} />
          <primitive object={material} attach="material" />
        </mesh>
      ))}
    </group>
  )
}
