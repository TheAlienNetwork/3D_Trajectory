import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame, useLoader } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { OBJLoader } from 'three-stdlib'
import { useTrajectoryStore } from '../../state/trajectoryStore'

function normalizeObject(root: THREE.Object3D, targetSize = 42) {
  const box = new THREE.Box3().setFromObject(root)
  const size = new THREE.Vector3()
  box.getSize(size)
  const maxDim = Math.max(size.x, size.y, size.z, 1e-6)
  const s = targetSize / maxDim
  root.scale.setScalar(s)
  root.updateMatrixWorld(true)
  box.setFromObject(root)
  const center = new THREE.Vector3()
  box.getCenter(center)
  root.position.x -= center.x
  root.position.z -= center.z
  root.position.y -= box.min.y
}

function GlbRig({ url }: { url: string }) {
  const gltf = useGLTF(url)
  const groupRef = useRef<THREE.Group>(null)
  const scene = useMemo(() => {
    const s = gltf.scene.clone()
    s.traverse((o) => {
      const m = o as THREE.Mesh
      if (m.isMesh) {
        m.castShadow = true
        m.receiveShadow = true
      }
    })
    normalizeObject(s)
    return s
  }, [gltf])
  useFrame((_, dt) => {
    if (groupRef.current) groupRef.current.rotation.y += dt * 0.004
  })
  return (
    <group ref={groupRef}>
      <primitive object={scene} />
    </group>
  )
}

function ObjRig({ url }: { url: string }) {
  const groupRef = useRef<THREE.Group>(null)
  const group = useLoader(OBJLoader, url)
  const scene = useMemo(() => {
    const s = group.clone(true)
    s.traverse((o) => {
      const m = o as THREE.Mesh
      if (m.isMesh) {
        m.castShadow = true
        m.receiveShadow = true
        if (!m.material || Array.isArray(m.material)) return
        const mat = m.material as THREE.MeshStandardMaterial
        if (mat.color) mat.color.multiplyScalar(1.05)
      }
    })
    normalizeObject(s)
    return s
  }, [group])
  useFrame((_, dt) => {
    if (groupRef.current) groupRef.current.rotation.y += dt * 0.004
  })
  return (
    <group ref={groupRef}>
      <primitive object={scene} />
    </group>
  )
}

export function RigModel() {
  const url = useTrajectoryStore((s) => s.rigObjectUrl)
  const format = useTrajectoryStore((s) => s.rigFormat)
  if (!url || format === 'none') return null
  if (format === 'glb') return <GlbRig url={url} />
  return <ObjRig url={url} />
}
