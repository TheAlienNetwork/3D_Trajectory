import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { RoundedBox } from '@react-three/drei'
import * as THREE from 'three'
import { useTrajectoryStore } from '../../state/trajectoryStore'

/** Floating glowing switch — toggles dark / light scene + UI theme. */
export function ThemeToggle3D() {
  const darkMode = useTrajectoryStore((s) => s.darkMode)
  const toggleDarkMode = useTrajectoryStore((s) => s.toggleDarkMode)
  const knob = useRef<THREE.Group>(null)
  const ringMat = useRef<THREE.MeshStandardMaterial>(null)

  const targetKnobX = darkMode ? 0.5 : -0.5
  const targetGlow = darkMode ? 1.35 : 0.45
  const knobEmissive = darkMode ? new THREE.Color('#22d3ee') : new THREE.Color('#94a3b8')
  const knobX = useRef(targetKnobX)

  useFrame((_, dt) => {
    knobX.current = THREE.MathUtils.damp(knobX.current, targetKnobX, 10, dt)
    if (knob.current) knob.current.position.x = knobX.current
    if (ringMat.current) {
      ringMat.current.emissiveIntensity = THREE.MathUtils.damp(
        ringMat.current.emissiveIntensity,
        targetGlow,
        8,
        dt,
      )
    }
  })

  return (
    <group position={[52, 42, 52]}>
      <group
        onClick={(e) => {
          e.stopPropagation()
          toggleDarkMode()
        }}
        onPointerOver={() => {
          document.body.style.cursor = 'pointer'
        }}
        onPointerOut={() => {
          document.body.style.cursor = 'auto'
        }}
      >
        <RoundedBox args={[2.35, 1.05, 1.15]} radius={0.2} smoothness={5} castShadow receiveShadow>
          <meshPhysicalMaterial
            color="#0b1220"
            metalness={0.92}
            roughness={0.22}
            clearcoat={0.85}
            clearcoatRoughness={0.15}
            emissive="#020617"
            emissiveIntensity={0.08}
          />
        </RoundedBox>
        <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, -0.62, 0]}>
          <ringGeometry args={[1.35, 1.62, 48]} />
          <meshStandardMaterial
            ref={ringMat}
            color="#0891b2"
            emissive="#22d3ee"
            emissiveIntensity={targetGlow}
            metalness={0.4}
            roughness={0.35}
            transparent
            opacity={0.5}
            side={THREE.DoubleSide}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
        <group ref={knob} position={[0, 0.12, 0.14]}>
          <mesh castShadow>
            <sphereGeometry args={[0.36, 28, 28]} />
            <meshPhysicalMaterial
              color="#f0fdfa"
              emissive={knobEmissive}
              emissiveIntensity={darkMode ? 0.95 : 0.35}
              metalness={0.65}
              roughness={0.18}
              clearcoat={1}
              clearcoatRoughness={0.1}
            />
          </mesh>
        </group>
        <pointLight position={[0, 0.6, 0.4]} intensity={darkMode ? 1.8 : 0.6} distance={8} decay={2} color="#67e8f9" />
      </group>
    </group>
  )
}
