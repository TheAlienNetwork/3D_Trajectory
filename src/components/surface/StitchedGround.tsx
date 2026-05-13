import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import type { ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import { ContactShadows } from '@react-three/drei'
import { useStitchedSatelliteTexture } from '../../hooks/useStitchedSatelliteTexture'
import { useStitchedTerrainDisplacement } from '../../hooks/useStitchedTerrainDisplacement'
import {
  STITCHED_GROUND_GROUP_Y_M,
  tileGridMercatorBbox,
  tileToLonLatNW,
  latLonToTileXY,
} from '../../domain/geo'
import { useTrajectoryStore } from '../../state/trajectoryStore'

const WELLHEAD_HOVER_M = 34
const OFFSET_INSPECT_DISMISS_MAP_M = 50

type StoreSnapshot = ReturnType<typeof useTrajectoryStore.getState>

function nearestOffsetHeadXZ(
  st: StoreSnapshot,
  point: THREE.Vector3,
): { x: number; z: number; d: number } | null {
  const candidates: { x: number; z: number }[] = []
  const p0o = st.offsetTrajectory?.points?.[0]
  if (p0o) candidates.push({ x: p0o.x, z: p0o.z })
  for (const b of st.extraPadTrajectories) {
    const p0 = b.trajectory?.points?.[0]
    if (p0) candidates.push({ x: p0.x, z: p0.z })
  }
  let best: { x: number; z: number; d: number } | null = null
  for (const c of candidates) {
    const d = Math.hypot(point.x - c.x, point.z - c.z)
    if (d < WELLHEAD_HOVER_M && (!best || d < best.d)) best = { x: c.x, z: c.z, d }
  }
  return best
}

function offsetSurfaceYAtXZ(
  mainT: StoreSnapshot['mainTrajectory'],
  offT: StoreSnapshot['offsetTrajectory'],
  extras: StoreSnapshot['extraPadTrajectories'],
  hx: number | null,
  hz: number | null,
): number {
  const eps = 0.85
  if (hx != null && hz != null) {
    const p0o = offT?.points?.[0]
    if (p0o && Math.hypot(p0o.x - hx, p0o.z - hz) < eps) return p0o.y
    for (const b of extras) {
      const p0 = b.trajectory?.points?.[0]
      if (p0 && Math.hypot(p0.x - hx, p0.z - hz) < eps) return p0.y
    }
  }
  return offT?.points?.[0]?.y ?? mainT?.points?.[0]?.y ?? 0
}

function minDistToAnyWellheadXZ(st: StoreSnapshot, point: THREE.Vector3): number {
  const heads: { x: number; z: number }[] = []
  const p0m = st.mainTrajectory?.points?.[0]
  if (p0m) heads.push({ x: p0m.x, z: p0m.z })
  const p0o = st.offsetTrajectory?.points?.[0]
  if (p0o) heads.push({ x: p0o.x, z: p0o.z })
  for (const b of st.extraPadTrajectories) {
    const p0 = b.trajectory?.points?.[0]
    if (p0) heads.push({ x: p0.x, z: p0.z })
  }
  let m = Number.POSITIVE_INFINITY
  for (const h of heads) m = Math.min(m, Math.hypot(point.x - h.x, point.z - h.z))
  return m
}

function installGroundPeepholeShader(mat: THREE.MeshPhysicalMaterial) {
  const uHoleCenter0 = new THREE.Uniform(new THREE.Vector2(0, 0))
  const uHoleRadius0 = new THREE.Uniform(0)
  const uHoleCenter1 = new THREE.Uniform(new THREE.Vector2(1e9, 1e9))
  const uHoleRadius1 = new THREE.Uniform(0)
  const uMapTime = new THREE.Uniform(0)
  mat.userData.peepholeUniforms = { uHoleCenter0, uHoleRadius0, uHoleCenter1, uHoleRadius1, uMapTime }

  mat.customProgramCacheKey = () => 'groundPeephole_v3'

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uHoleCenter0 = uHoleCenter0
    shader.uniforms.uHoleRadius0 = uHoleRadius0
    shader.uniforms.uHoleCenter1 = uHoleCenter1
    shader.uniforms.uHoleRadius1 = uHoleRadius1
    shader.uniforms.uMapTime = uMapTime
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHoleWPos;\n')
      .replace(
        '#include <displacementmap_vertex>',
        `#include <displacementmap_vertex>
vHoleWPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform vec2 uHoleCenter0;\nuniform float uHoleRadius0;\nuniform vec2 uHoleCenter1;\nuniform float uHoleRadius1;\nuniform float uMapTime;\nvarying vec3 vHoleWPos;\n',
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
{
  float d0 = distance( vHoleWPos.xz, uHoleCenter0 );
  float d1 = distance( vHoleWPos.xz, uHoleCenter1 );
  bool in0 = uHoleRadius0 > 1e-4 && d0 < uHoleRadius0;
  bool in1 = uHoleRadius1 > 1e-4 && d1 < uHoleRadius1;
  if ( in0 || in1 ) discard;
  if ( uHoleRadius0 > 1e-4 ) {
    float rim0 = 1.0 - smoothstep( 0.0, 2.4, d0 - uHoleRadius0 );
    diffuseColor.rgb += vec3( 0.05, 0.09, 0.13 ) * rim0 * ( 0.42 + 0.24 * sin( uMapTime * 3.05 ) );
  }
  if ( uHoleRadius1 > 1e-4 ) {
    float rim1 = 1.0 - smoothstep( 0.0, 2.4, d1 - uHoleRadius1 );
    diffuseColor.rgb += vec3( 0.09, 0.06, 0.04 ) * rim1 * ( 0.38 + 0.22 * sin( uMapTime * 2.85 ) );
  }
}`,
      )
  }
  mat.needsUpdate = true
}

export function StitchedGround() {
  const { gl } = useThree()
  const meshRef = useRef<THREE.Mesh>(null)
  const lat = useTrajectoryStore((s) => s.lat)
  const lon = useTrajectoryStore((s) => s.lon)
  const tileZoom = useTrajectoryStore((s) => s.tileZoom)
  const tileGrid = useTrajectoryStore((s) => s.tileGrid)
  const darkMode = useTrajectoryStore((s) => s.darkMode)
  const mainTrajectory = useTrajectoryStore((s) => s.mainTrajectory)
  const offsetTrajectory = useTrajectoryStore((s) => s.offsetTrajectory)
  const extraPadTrajectories = useTrajectoryStore((s) => s.extraPadTrajectories)
  const surfacePeepholeMainOpen = useTrajectoryStore((s) => s.surfacePeepholeMainOpen)
  const surfacePeepholeOffsetOpen = useTrajectoryStore((s) => s.surfacePeepholeOffsetOpen)
  const surfacePeepholeOffsetHoleX = useTrajectoryStore((s) => s.surfacePeepholeOffsetHoleX)
  const surfacePeepholeOffsetHoleZ = useTrajectoryStore((s) => s.surfacePeepholeOffsetHoleZ)
  const surfaceMapOpacity = useTrajectoryStore((s) => s.surfaceMapOpacity)

  const mainGlowRef = useRef<THREE.Mesh>(null)
  const mainFeatherRef = useRef<THREE.Mesh>(null)
  const offGlowRef = useRef<THREE.Mesh>(null)
  const offFeatherRef = useRef<THREE.Mesh>(null)

  const mainGlowMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: darkMode ? '#93c5fd' : '#0ea5e9',
        transparent: true,
        opacity: 0,
        toneMapped: false,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    [darkMode],
  )
  const mainFeatherMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: darkMode ? '#7dd3fc' : '#38bdf8',
        transparent: true,
        opacity: 0,
        toneMapped: false,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    [darkMode],
  )
  const offGlowMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: darkMode ? '#fed7aa' : '#fb923c',
        transparent: true,
        opacity: 0,
        toneMapped: false,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    [darkMode],
  )
  const offFeatherMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: darkMode ? '#fdba74' : '#fdba74',
        transparent: true,
        opacity: 0,
        toneMapped: false,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    [darkMode],
  )

  const odd = (() => {
    const g = Math.max(1, Math.floor(tileGrid))
    return g % 2 === 0 ? g + 1 : g
  })()

  const texState = useStitchedSatelliteTexture(lat, lon, tileZoom, odd)
  const terrainState = useStitchedTerrainDisplacement(lat, lon, tileZoom, odd)
  const terrainDisp = terrainState.status === 'ready' ? terrainState : null

  const geom = useMemo(() => {
    if (texState.status !== 'ready') {
      return new THREE.PlaneGeometry(400, 400, 1, 1)
    }
    const segments = terrainDisp != null ? Math.min(112, Math.max(48, odd * 10)) : 1
    return new THREE.PlaneGeometry(texState.widthM, texState.heightM, segments, segments)
  }, [texState, terrainDisp, odd])

  const material = useMemo(() => {
    if (texState.status === 'ready') {
      const m = new THREE.MeshPhysicalMaterial({
        map: texState.texture,
        color: darkMode ? new THREE.Color('#c4ccd4') : new THREE.Color('#ffffff'),
        roughness: darkMode ? 0.74 : 0.82,
        metalness: darkMode ? 0.06 : 0,
        clearcoat: darkMode ? 0.12 : 0.06,
        clearcoatRoughness: 0.4,
        emissive: darkMode ? new THREE.Color('#020617') : new THREE.Color('#000000'),
        emissiveIntensity: darkMode ? 0.012 : 0,
        transparent: true,
        opacity: 1,
      })
      if (terrainDisp) {
        m.displacementMap = terrainDisp.displacementTexture
        m.displacementScale = terrainDisp.displacementScale
        m.displacementBias = terrainDisp.displacementBias
      }
      return m
    }
    return new THREE.MeshPhysicalMaterial({
      color: texState.status === 'loading' ? (darkMode ? '#0f172a' : '#cbd5e1') : darkMode ? '#1e293b' : '#e2e8f0',
      roughness: 1,
      metalness: darkMode ? 0.12 : 0,
    })
  }, [texState, darkMode, terrainDisp])

  useEffect(() => {
    return () => {
      geom.dispose()
      material.dispose()
    }
  }, [geom, material])

  useEffect(() => {
    if (texState.status !== 'ready') return
    const tex = texState.texture
    const cap = gl.capabilities.getMaxAnisotropy?.() ?? 8
    tex.anisotropy = Math.min(16, cap)
    tex.needsUpdate = true
  }, [texState, gl])

  useEffect(() => {
    if (texState.status !== 'ready') return
    const mat = material as THREE.MeshPhysicalMaterial
    installGroundPeepholeShader(mat)
  }, [material, texState.status])

  useEffect(() => {
    return () => {
      mainGlowMat.dispose()
      mainFeatherMat.dispose()
      offGlowMat.dispose()
      offFeatherMat.dispose()
    }
  }, [mainGlowMat, mainFeatherMat, offGlowMat, offFeatherMat])

  useFrame((state, dt) => {
    const mesh = meshRef.current
    if (!mesh) return
    const mat = mesh.material as THREE.MeshPhysicalMaterial
    mat.opacity = surfaceMapOpacity
    const u = mat.userData.peepholeUniforms as
      | {
          uHoleCenter0: THREE.Uniform<THREE.Vector2>
          uHoleRadius0: THREE.Uniform<number>
          uHoleCenter1: THREE.Uniform<THREE.Vector2>
          uHoleRadius1: THREE.Uniform<number>
          uMapTime: THREE.Uniform<number>
        }
      | undefined
    if (!u) return
    u.uMapTime.value = state.clock.elapsedTime
    const p0m = mainTrajectory?.points?.[0]
    u.uHoleCenter0.value.set(p0m?.x ?? 0, p0m?.z ?? 0)
    const p0o = offsetTrajectory?.points?.[0]
    const hx = surfacePeepholeOffsetHoleX
    const hz = surfacePeepholeOffsetHoleZ
    if (surfacePeepholeOffsetOpen && hx != null && hz != null) {
      u.uHoleCenter1.value.set(hx, hz)
    } else if (p0o) {
      u.uHoleCenter1.value.set(p0o.x, p0o.z)
    } else {
      u.uHoleCenter1.value.set(1e9, 1e9)
    }
    const k = Math.min(1, dt * 4.2)
    const t0 = surfacePeepholeMainOpen ? 28 : 0
    const t1 = surfacePeepholeOffsetOpen && (p0o || (hx != null && hz != null)) ? 28 : 0
    u.uHoleRadius0.value += (t0 - u.uHoleRadius0.value) * k
    u.uHoleRadius1.value += (t1 - u.uHoleRadius1.value) * k

    const r0 = u.uHoleRadius0.value
    const r1 = u.uHoleRadius1.value
    const tGlow = state.clock.elapsedTime * 1.35
    const breathe = Math.sin(tGlow) * 0.5 + 0.5
    const fade = breathe * breathe * (3 - 2 * breathe)
    const coreAlpha = 0.018 + 0.038 * fade
    const featherAlpha = 0.004 + 0.028 * fade * fade

    const gm = mainGlowRef.current
    const gmf = mainFeatherRef.current
    if (gm && gmf && p0m) {
      const show = surfacePeepholeMainOpen && r0 > 0.35
      gm.visible = show
      gmf.visible = show
      gm.position.set(p0m.x, p0m.y + 0.12, p0m.z)
      gmf.position.copy(gm.position)
      gm.scale.setScalar(Math.max(0.01, r0 * 1.008))
      gmf.scale.setScalar(Math.max(0.01, r0 * 1.045))
      mainGlowMat.opacity = show ? coreAlpha : 0
      mainFeatherMat.opacity = show ? featherAlpha : 0
    }
    const go = offGlowRef.current
    const gof = offFeatherRef.current
    const offY = offsetSurfaceYAtXZ(mainTrajectory, offsetTrajectory, extraPadTrajectories, hx, hz)
    const cx =
      surfacePeepholeOffsetOpen && hx != null && hz != null ? hx : p0o != null ? p0o.x : null
    const cz =
      surfacePeepholeOffsetOpen && hx != null && hz != null ? hz : p0o != null ? p0o.z : null
    if (go && gof && cx != null && cz != null) {
      const show = surfacePeepholeOffsetOpen && r1 > 0.35
      go.visible = show
      gof.visible = show
      go.position.set(cx, offY + 0.12, cz)
      gof.position.copy(go.position)
      go.scale.setScalar(Math.max(0.01, r1 * 1.008))
      gof.scale.setScalar(Math.max(0.01, r1 * 1.045))
      offGlowMat.opacity = show ? coreAlpha : 0
      offFeatherMat.opacity = show ? featherAlpha * 0.95 : 0
    }
  })

  const updateHoverPeepholes = useCallback((point: THREE.Vector3) => {
    const st = useTrajectoryStore.getState()
    const p0m = st.mainTrajectory?.points?.[0]
    const cxm = p0m?.x ?? 0
    const czm = p0m?.z ?? 0
    const dMain = Math.hypot(point.x - cxm, point.z - czm)
    const bestOff = nearestOffsetHeadXZ(st, point)
    const dOff = bestOff?.d ?? Number.POSITIVE_INFINITY
    const overMain = dMain < WELLHEAD_HOVER_M
    const overOff = bestOff != null
    if (overMain && overOff) {
      if (dMain <= dOff) st.setSurfacePeepholeHoverState(true, false, null)
      else st.setSurfacePeepholeHoverState(false, true, { x: bestOff.x, z: bestOff.z })
    } else if (overMain) {
      st.setSurfacePeepholeHoverState(true, false, null)
    } else if (overOff) {
      st.setSurfacePeepholeHoverState(false, true, { x: bestOff.x, z: bestOff.z })
    } else {
      st.setSurfacePeepholeHoverState(false, false, null)
    }
  }, [])

  const onPointerMove = useCallback(
    (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation()
      updateHoverPeepholes(e.point)
    },
    [updateHoverPeepholes],
  )

  const onPointerOut = useCallback(() => {
    useTrajectoryStore.getState().setSurfacePeepholeHoverState(false, false, null)
  }, [])

  const onClick = useCallback((e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation()
    const st = useTrajectoryStore.getState()
    const dMin = minDistToAnyWellheadXZ(st, e.point)
    if (st.offsetWellInspectLocked && dMin > OFFSET_INSPECT_DISMISS_MAP_M) {
      st.dismissOffsetWellInspect()
    }
  }, [])

  return (
    <>
      <group position={[0, STITCHED_GROUND_GROUP_Y_M, 0]}>
        <mesh
          ref={meshRef}
          rotation={[-Math.PI / 2, 0, 0]}
          receiveShadow
          geometry={geom}
          material={material}
          onPointerMove={onPointerMove}
          onPointerOut={onPointerOut}
          onClick={onClick}
        />
        <ContactShadows
          opacity={darkMode ? 0.38 : 0.32}
          scale={600}
          blur={2.4}
          far={28}
          color={darkMode ? '#020617' : '#1e293b'}
        />
      </group>
      <mesh
        ref={mainGlowRef}
        rotation={[-Math.PI / 2, 0, 0]}
        renderOrder={4}
        visible={false}
      >
        <ringGeometry args={[0.982, 1.003, 96]} />
        <primitive object={mainGlowMat} attach="material" />
      </mesh>
      <mesh ref={mainFeatherRef} rotation={[-Math.PI / 2, 0, 0]} renderOrder={3} visible={false}>
        <ringGeometry args={[0.88, 1.06, 96]} />
        <primitive object={mainFeatherMat} attach="material" />
      </mesh>
      <mesh ref={offGlowRef} rotation={[-Math.PI / 2, 0, 0]} renderOrder={4} visible={false}>
        <ringGeometry args={[0.982, 1.003, 96]} />
        <primitive object={offGlowMat} attach="material" />
      </mesh>
      <mesh ref={offFeatherRef} rotation={[-Math.PI / 2, 0, 0]} renderOrder={3} visible={false}>
        <ringGeometry args={[0.88, 1.06, 96]} />
        <primitive object={offFeatherMat} attach="material" />
      </mesh>
    </>
  )
}

export function GroundBboxReadout() {
  const lat = useTrajectoryStore((s) => s.lat)
  const lon = useTrajectoryStore((s) => s.lon)
  const tileZoom = useTrajectoryStore((s) => s.tileZoom)
  const tileGrid = useTrajectoryStore((s) => s.tileGrid)
  const odd = (() => {
    const g = Math.max(1, Math.floor(tileGrid))
    return g % 2 === 0 ? g + 1 : g
  })()
  const { x: cx, y: cy } = latLonToTileXY(lat, lon, tileZoom)
  const half = Math.floor(odd / 2)
  const x0 = cx - half
  const y0 = cy - half
  const nw = tileToLonLatNW(x0, y0, tileZoom)
  const se = tileToLonLatNW(x0 + odd, y0 + odd, tileZoom)
  const bbox = tileGridMercatorBbox(lat, lon, tileZoom, odd)
  return (
    <div className="readout">
      <div>
        Tile origin: x={x0}, y={y0}, z={tileZoom}
      </div>
      <div>
        NW {nw.lat.toFixed(5)}°, {nw.lon.toFixed(5)}° — SE {se.lat.toFixed(5)}°, {se.lon.toFixed(5)}°
      </div>
      <div>
        Plane ~{bbox.widthM.toFixed(0)} m × {bbox.heightM.toFixed(0)} m (Web Mercator)
      </div>
    </div>
  )
}
