import { useEffect, useMemo, useRef } from 'react'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import { Html } from '@react-three/drei'
import * as THREE from 'three'
import { trajectoryToVectors } from '../../domain/trajectoryMath'
import type { SurveyStation, TrajectoryResult } from '../../domain/surveyTypes'
import { useTrajectoryStore } from '../../state/trajectoryStore'
import { StationArHud } from './StationArHud'

function sortedStations(rows: SurveyStation[]): SurveyStation[] {
  return [...rows].sort((a, b) => a.md - b.md)
}

type OrbProps = {
  i: number
  p: THREE.Vector3
  trajectory: TrajectoryResult
  st: SurveyStation | undefined
  isFocus: boolean
  anticollisionDanger: boolean
  darkMode: boolean
  stationArInspectOpen: boolean
  stationInspectOpenedAt: number
  openStationArInspect: (index: number) => void
  closeStationArInspect: () => void
  reportStationC2c: (well: 'main' | 'offset', index: number) => void
}

function StationOrbMarker({
  i,
  p,
  trajectory,
  st,
  isFocus,
  anticollisionDanger,
  darkMode,
  stationArInspectOpen,
  stationInspectOpenedAt,
  openStationArInspect,
  closeStationArInspect,
  reportStationC2c,
}: OrbProps) {
  const pulseRef = useRef(0)
  const scaleGroupRef = useRef<THREE.Group>(null)

  useEffect(() => {
    if (stationArInspectOpen && isFocus) pulseRef.current = 1
  }, [stationInspectOpenedAt, stationArInspectOpen, isFocus])

  useFrame((_, dt) => {
    const g = scaleGroupRef.current
    if (!g) return
    if (pulseRef.current <= 0) {
      g.scale.setScalar(1)
      return
    }
    pulseRef.current = Math.max(0, pulseRef.current - dt * 2.4)
    const t = pulseRef.current
    const wobble = 1 + 0.22 * Math.sin((1 - t) * Math.PI * 2.8)
    g.scale.setScalar(wobble)
  })

  const r = isFocus ? 2.8 : 1.7
  const cumMd = trajectory.cumulativeMd[i] ?? 0

  const onOrbClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation()
    openStationArInspect(i)
    reportStationC2c('main', i)
  }

  const showAr = isFocus && stationArInspectOpen && st
  const showTag = isFocus && st && !stationArInspectOpen

  return (
    <group position={p}>
      <group ref={scaleGroupRef}>
        <mesh
          castShadow
          onClick={onOrbClick}
          onPointerOver={() => {
            document.body.style.cursor = 'pointer'
          }}
          onPointerOut={() => {
            document.body.style.cursor = ''
          }}
        >
          <sphereGeometry args={[r, 22, 22]} />
          <meshPhysicalMaterial
            color={
              anticollisionDanger
                ? darkMode
                  ? '#fecaca'
                  : '#450a0a'
                : isFocus
                  ? darkMode
                    ? '#ecfeff'
                    : '#0f172a'
                  : darkMode
                    ? '#0ea5e9'
                    : '#0284c7'
            }
            emissive={
              anticollisionDanger
                ? darkMode
                  ? '#ef4444'
                  : '#b91c1c'
                : isFocus
                  ? darkMode
                    ? '#22d3ee'
                    : '#06b6d4'
                  : darkMode
                    ? '#0369a1'
                    : '#0e7490'
            }
            emissiveIntensity={
              anticollisionDanger ? (darkMode ? 1.2 : 0.8) : isFocus ? (darkMode ? 1.45 : 0.85) : darkMode ? 0.5 : 0.35
            }
            metalness={0.2}
            roughness={0.35}
            clearcoat={isFocus ? 0.95 : 0.5}
            transparent={!(isFocus || anticollisionDanger)}
            opacity={isFocus || anticollisionDanger ? 1 : 0.55}
            depthWrite={false}
          />
        </mesh>
      </group>

      {isFocus && st && (
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[r * 2.4, 0.12, 12, 48]} />
          <meshBasicMaterial
            color={anticollisionDanger ? (darkMode ? '#f87171' : '#991b1b') : darkMode ? '#67e8f9' : '#0e7490'}
            transparent
            opacity={stationArInspectOpen ? 0.95 : 0.85}
            toneMapped={false}
            depthWrite={false}
          />
        </mesh>
      )}

      {showTag && (
        <Html center distanceFactor={14} style={{ pointerEvents: 'none', userSelect: 'none' }}>
          <div className="station-tag station-tag--glass">
            <strong>MD {st.md.toFixed(0)} m</strong>
            <span>
              Inc {st.inc.toFixed(1)}° · Azi {st.azi.toFixed(1)}°
            </span>
          </div>
        </Html>
      )}

      {showAr && (
        <Html center distanceFactor={11} style={{ pointerEvents: 'auto', userSelect: 'none' }}>
          <StationArHud
            index={i}
            total={trajectory.points.length}
            station={st}
            cumulativeMd={cumMd}
            eastM={p.x}
            northM={p.z}
            tvdM={-p.y}
            darkMode={darkMode}
            onClose={() => closeStationArInspect()}
          />
        </Html>
      )}
    </group>
  )
}

export function StationMarkers({
  trajectory,
  survey,
  anticollisionDanger = false,
}: {
  trajectory: TrajectoryResult
  survey: SurveyStation[]
  anticollisionDanger?: boolean
}) {
  const focused = useTrajectoryStore((s) => s.focusedStationIndex)
  const darkMode = useTrajectoryStore((s) => s.darkMode)
  const stationArInspectOpen = useTrajectoryStore((s) => s.stationArInspectOpen)
  const stationInspectOpenedAt = useTrajectoryStore((s) => s.stationInspectOpenedAt)
  const openStationArInspect = useTrajectoryStore((s) => s.openStationArInspect)
  const closeStationArInspect = useTrajectoryStore((s) => s.closeStationArInspect)
  const reportStationC2c = useTrajectoryStore((s) => s.reportStationC2c)

  const pts = useMemo(() => trajectoryToVectors(trajectory), [trajectory])
  const ordered = useMemo(() => sortedStations(survey), [survey])

  if (pts.length === 0) return null

  return (
    <group>
      {pts.map((p, i) => (
        <StationOrbMarker
          key={`st-${i}-${p.x.toFixed(2)}`}
          i={i}
          p={p}
          trajectory={trajectory}
          st={ordered[i]}
          isFocus={i === focused}
          anticollisionDanger={anticollisionDanger}
          darkMode={darkMode}
          stationArInspectOpen={stationArInspectOpen}
          stationInspectOpenedAt={stationInspectOpenedAt}
          openStationArInspect={openStationArInspect}
          closeStationArInspect={closeStationArInspect}
          reportStationC2c={reportStationC2c}
        />
      ))}
    </group>
  )
}
