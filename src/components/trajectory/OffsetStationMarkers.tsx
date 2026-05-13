import { useMemo, useRef, useEffect } from 'react'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import { Html } from '@react-three/drei'
import * as THREE from 'three'
import { trajectoryToVectors } from '../../domain/trajectoryMath'
import type { SurveyStation, TrajectoryResult } from '../../domain/surveyTypes'
import { useTrajectoryStore } from '../../state/trajectoryStore'

function sortedStations(rows: SurveyStation[]): SurveyStation[] {
  return [...rows].sort((a, b) => a.md - b.md)
}

type OrbProps = {
  i: number
  p: THREE.Vector3
  st: SurveyStation | undefined
  isFocus: boolean
  /** Strong orange surface marker while the rig follows the main well (offset head stays visible on the pad). */
  isPadSurfaceHead: boolean
  anticollisionDanger: boolean
  enableGlassPortal: boolean
  /** When set, clicks report C2C vs main for this additional pad offset well (no glass portal). */
  padExtraWellId?: string
  darkMode: boolean
  portalPulse: number
  openOffsetGlassPortal: (index: number) => void
  reportStationC2c: (well: 'main' | 'offset', index: number) => void
  reportPadExtraStationC2c: (extraPadWellId: string, index: number) => void
}

function OffsetOrb({
  i,
  p,
  st,
  isFocus,
  isPadSurfaceHead,
  anticollisionDanger,
  enableGlassPortal,
  padExtraWellId,
  darkMode,
  portalPulse,
  openOffsetGlassPortal,
  reportStationC2c,
  reportPadExtraStationC2c,
}: OrbProps) {
  const pulseRef = useRef(0)
  const scaleGroupRef = useRef<THREE.Group>(null)

  useEffect(() => {
    if (portalPulse && isFocus) pulseRef.current = 1
  }, [portalPulse, isFocus])

  useFrame((_, dt) => {
    const g = scaleGroupRef.current
    if (!g) return
    if (pulseRef.current <= 0) {
      g.scale.setScalar(1)
      return
    }
    pulseRef.current = Math.max(0, pulseRef.current - dt * 2.4)
    const t = pulseRef.current
    const wobble = 1 + 0.2 * Math.sin((1 - t) * Math.PI * 2.8)
    g.scale.setScalar(wobble)
  })

  const prominent = isFocus || isPadSurfaceHead
  const r = isFocus ? 2.6 : isPadSurfaceHead ? 2.42 : 1.55

  const onClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation()
    if (padExtraWellId) {
      reportPadExtraStationC2c(padExtraWellId, i)
      return
    }
    if (!enableGlassPortal) return
    openOffsetGlassPortal(i)
    reportStationC2c('offset', i)
  }

  const pointerOrb = Boolean(enableGlassPortal || padExtraWellId)
  const orangeIdle = darkMode ? '#fb923c' : '#c2410c'
  const orangeIdleEm = darkMode ? '#9a3412' : '#9a3412'
  const dangerColor = darkMode ? '#fecaca' : '#450a0a'
  const dangerEm = darkMode ? '#ef4444' : '#b91c1c'

  return (
    <group position={p}>
      <group ref={scaleGroupRef}>
        <mesh
          castShadow
          onClick={onClick}
          onPointerOver={() => {
            if (pointerOrb) document.body.style.cursor = 'pointer'
          }}
          onPointerOut={() => {
            document.body.style.cursor = ''
          }}
        >
          <sphereGeometry args={[r, 20, 20]} />
          <meshPhysicalMaterial
            color={
              anticollisionDanger
                ? dangerColor
                : isFocus
                  ? darkMode
                    ? '#ffedd5'
                    : '#431407'
                  : orangeIdle
            }
            emissive={anticollisionDanger ? dangerEm : isFocus ? (darkMode ? '#f97316' : '#ea580c') : orangeIdleEm}
            emissiveIntensity={
              anticollisionDanger
                ? darkMode
                  ? 1.15
                  : 0.75
                : isFocus
                  ? darkMode
                    ? 0.95
                    : 0.55
                  : isPadSurfaceHead
                    ? darkMode
                      ? 0.62
                      : 0.48
                    : darkMode
                      ? 0.42
                      : 0.32
            }
            metalness={0.25}
            roughness={0.38}
            clearcoat={isFocus ? 0.85 : isPadSurfaceHead ? 0.72 : 0.45}
            transparent={!(prominent || anticollisionDanger)}
            opacity={prominent || anticollisionDanger ? 1 : 0.58}
            depthWrite={false}
          />
        </mesh>
      </group>
      {((isFocus && st) || (isPadSurfaceHead && st)) && (
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[r * 2.2, 0.1, 10, 40]} />
          <meshBasicMaterial
            color={anticollisionDanger ? (darkMode ? '#f87171' : '#991b1b') : darkMode ? '#fdba74' : '#c2410c'}
            transparent
            opacity={0.88}
            toneMapped={false}
            depthWrite={false}
          />
        </mesh>
      )}
      {isFocus && st && enableGlassPortal && !padExtraWellId && (
        <Html center distanceFactor={13} style={{ pointerEvents: 'none', userSelect: 'none' }}>
          <div className="station-tag station-tag--offset">
            <strong>OFFSET MD {st.md.toFixed(0)} m</strong>
            <span>
              Inc {st.inc.toFixed(1)}° · Azi {st.azi.toFixed(1)}° — click for glass view
            </span>
          </div>
        </Html>
      )}
    </group>
  )
}

export function OffsetStationMarkers({
  trajectory,
  survey,
  anticollisionDanger = false,
  enableGlassPortal = true,
  padExtraWellId,
}: {
  trajectory: TrajectoryResult
  survey: SurveyStation[]
  anticollisionDanger?: boolean
  enableGlassPortal?: boolean
  padExtraWellId?: string
}) {
  const focused = useTrajectoryStore((s) => s.focusedStationIndex)
  const darkMode = useTrajectoryStore((s) => s.darkMode)
  const cameraFollowWell = useTrajectoryStore((s) => s.cameraFollowWell)
  const offsetGlassOpenedAt = useTrajectoryStore((s) => s.offsetGlassOpenedAt)
  const openOffsetGlassPortal = useTrajectoryStore((s) => s.openOffsetGlassPortal)
  const reportStationC2c = useTrajectoryStore((s) => s.reportStationC2c)
  const reportPadExtraStationC2c = useTrajectoryStore((s) => s.reportPadExtraStationC2c)

  const pts = useMemo(() => trajectoryToVectors(trajectory), [trajectory])
  const ordered = useMemo(() => sortedStations(survey), [survey])

  if (pts.length === 0) return null

  return (
    <group>
      {pts.map((p, i) => (
        <OffsetOrb
          key={`off-${i}-${p.x.toFixed(2)}`}
          i={i}
          p={p}
          st={ordered[i]}
          isFocus={cameraFollowWell === 'offset' && i === focused}
          isPadSurfaceHead={i === 0 && cameraFollowWell === 'main'}
          anticollisionDanger={anticollisionDanger}
          enableGlassPortal={enableGlassPortal}
          padExtraWellId={padExtraWellId}
          darkMode={darkMode}
          portalPulse={offsetGlassOpenedAt}
          openOffsetGlassPortal={openOffsetGlassPortal}
          reportStationC2c={reportStationC2c}
          reportPadExtraStationC2c={reportPadExtraStationC2c}
        />
      ))}
    </group>
  )
}
