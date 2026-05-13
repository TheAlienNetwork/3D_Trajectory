import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { trajectoryToVectors } from '../../domain/trajectoryMath'
import { useTrajectoryStore } from '../../state/trajectoryStore'

function makeRadialGlassAlphaMap() {
  const s = 512
  const canvas = document.createElement('canvas')
  canvas.width = s
  canvas.height = s
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const cx = s / 2
  const cy = s / 2
  const R = s / 2 - 2
  const g = ctx.createRadialGradient(cx, cy, R * 0.12, cx, cy, R)
  g.addColorStop(0, 'rgba(255,255,255,0)')
  g.addColorStop(0.28, 'rgba(255,255,255,0.06)')
  g.addColorStop(0.48, 'rgba(255,255,255,0.92)')
  g.addColorStop(0.78, 'rgba(255,255,255,0.5)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, s, s)
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.ClampToEdgeWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  return tex
}

const PLANE_WORLD_RADIUS = 52

/** Futuristic glass “floor” at offset station: radial fade into map, then dissolves so you can sight downhole. */
export function OffsetWellGlassPortal() {
  const offsetT = useTrajectoryStore((s) => s.offsetTrajectory)
  const idx = useTrajectoryStore((s) => s.focusedStationIndex)
  const portalActive = useTrajectoryStore((s) => s.offsetGlassPortalActive)
  const hidePortalVisual = useTrajectoryStore((s) => s.hideOffsetGlassPortalVisual)
  const darkMode = useTrajectoryStore((s) => s.darkMode)

  const matRef = useRef<THREE.MeshPhysicalMaterial>(null)
  const fadeT = useRef(0)
  const wasActive = useRef(false)
  const closingSent = useRef(false)

  const alphaMap = useMemo(() => makeRadialGlassAlphaMap(), [])
  const geom = useMemo(() => new THREE.PlaneGeometry(2, 2, 1, 1), [])

  useEffect(() => {
    return () => {
      geom.dispose()
      alphaMap?.dispose()
    }
  }, [geom, alphaMap])

  useEffect(() => {
    if (portalActive) {
      fadeT.current = 0
      wasActive.current = true
      closingSent.current = false
    }
  }, [portalActive])

  const pts = useMemo(() => (offsetT ? trajectoryToVectors(offsetT) : []), [offsetT])

  useFrame((_, dt) => {
    const m = matRef.current
    if (!m || !portalActive || !wasActive.current) return
    fadeT.current = Math.min(1, fadeT.current + dt * 0.55)
    const base = darkMode ? 0.78 : 0.72
    m.opacity = Math.max(0, base * (1 - fadeT.current * 1.05))
    if (!closingSent.current && (fadeT.current >= 0.98 || m.opacity <= 0.02)) {
      closingSent.current = true
      wasActive.current = false
      hidePortalVisual()
    }
  })

  if (!portalActive || !offsetT || pts.length === 0) return null

  const i = THREE.MathUtils.clamp(idx, 0, pts.length - 1)
  const p = pts[i]

  return (
    <mesh
      position={[p.x, p.y + 0.06, p.z]}
      rotation={[-Math.PI / 2, 0, 0]}
      scale={[PLANE_WORLD_RADIUS, PLANE_WORLD_RADIUS, 1]}
      geometry={geom}
    >
      <meshPhysicalMaterial
        ref={matRef}
        color={darkMode ? '#bae6fd' : '#e0f2fe'}
        transparent
        opacity={0.78}
        roughness={0.18}
        metalness={0.08}
        transmission={0.42}
        thickness={0.35}
        ior={1.38}
        clearcoat={0.55}
        clearcoatRoughness={0.22}
        depthWrite={false}
        toneMapped={false}
        alphaMap={alphaMap ?? undefined}
        side={THREE.DoubleSide}
      />
    </mesh>
  )
}
