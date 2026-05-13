import { useEffect, useLayoutEffect, useRef } from 'react'
import type { ComponentRef } from 'react'
import { CameraControls } from '@react-three/drei'
import * as THREE from 'three'
import { useTrajectoryStore } from '../../state/trajectoryStore'

function isTypingTarget(el: EventTarget | null) {
  if (!el || !(el instanceof HTMLElement)) return false
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable
}

/**
 * Side + elevated eye relative to station P and hole tangent T.
 * Near-surface stations use a dedicated aerial-style frame (high eye, modest oblique) so tiles read sharp.
 */
function framingForStation(
  P: THREE.Vector3,
  T0: THREE.Vector3,
  opts: { surfaceProximate: boolean },
) {
  const T = T0.clone().normalize()
  const up = new THREE.Vector3(0, 1, 0)
  let side = new THREE.Vector3().crossVectors(T, up)
  if (side.lengthSq() < 1e-8) side = new THREE.Vector3().crossVectors(T, new THREE.Vector3(1, 0, 0))
  side.normalize()
  const depth = Math.max(0, -P.y)

  if (opts.surfaceProximate) {
    // Zoomed-out cinematic aerial: strong horizontal offset + high eye (never nadir on the rig).
    const spanH = THREE.MathUtils.clamp(215 + depth * 1.55, 235, 780)
    const spanV = THREE.MathUtils.clamp(268 + depth * 1.05, 248, 680)
    const eye = P.clone()
      .add(side.clone().multiplyScalar(spanH * 0.64))
      .add(up.clone().multiplyScalar(spanV * 0.5))
      .add(T.clone().multiplyScalar(-spanH * 0.4))
    const target = P.clone()
      .add(T.clone().multiplyScalar(Math.min(spanH * 0.48, 340)))
      .add(side.clone().multiplyScalar(-spanH * 0.085))
    return { eye, target }
  }

  let dist = THREE.MathUtils.clamp(52 + depth * 0.075, 64, 520)
  let lift = THREE.MathUtils.clamp(30 + depth * 0.038, 22, 220)
  const eye = P.clone()
    .add(side.clone().multiplyScalar(dist))
    .add(up.clone().multiplyScalar(lift))
    .add(T.clone().multiplyScalar(-dist * 0.14))
  const target = P.clone().add(T.clone().multiplyScalar(Math.min(dist * 0.42, 150)))
  return { eye, target }
}

function framingInspectStation(P: THREE.Vector3, T0: THREE.Vector3) {
  const T = T0.clone().normalize()
  const worldUp = new THREE.Vector3(0, 1, 0)
  let right = new THREE.Vector3().crossVectors(T, worldUp)
  if (right.lengthSq() < 1e-8) right = new THREE.Vector3().crossVectors(T, new THREE.Vector3(1, 0, 0))
  right.normalize()
  const eye = P.clone()
    .add(right.clone().multiplyScalar(10.5))
    .add(worldUp.clone().multiplyScalar(6.8))
    .add(T.clone().multiplyScalar(-5.2))
  const target = P.clone().add(T.clone().multiplyScalar(0.4))
  return { eye, target }
}

/** Offset-well glass portal: sight slightly above station, look down along hole / drill string. */
function framingOffsetWellLookdown(P: THREE.Vector3, T0: THREE.Vector3) {
  const T = T0.clone().normalize()
  const up = new THREE.Vector3(0, 1, 0)
  const eye = P.clone().add(up.clone().multiplyScalar(9.5)).add(T.clone().multiplyScalar(-22))
  const target = P.clone().add(T.clone().multiplyScalar(140))
  return { eye, target }
}

export function SurveyCameraRig() {
  const ref = useRef<ComponentRef<typeof CameraControls>>(null)
  const mainT = useTrajectoryStore((s) => s.mainTrajectory)
  const offsetT = useTrajectoryStore((s) => s.offsetTrajectory)
  const cameraFollowWell = useTrajectoryStore((s) => s.cameraFollowWell)
  const offsetGlassPortalActive = useTrajectoryStore((s) => s.offsetGlassPortalActive)
  const offsetWellInspectLocked = useTrajectoryStore((s) => s.offsetWellInspectLocked)
  const idx = useTrajectoryStore((s) => s.focusedStationIndex)
  const stationArInspectOpen = useTrajectoryStore((s) => s.stationArInspectOpen)
  const gestureDrillOrbitYaw = useTrajectoryStore((s) => s.gestureDrillOrbitYaw)
  const gestureDrillOrbitPitch = useTrajectoryStore((s) => s.gestureDrillOrbitPitch)
  const closeStationArInspect = useTrajectoryStore((s) => s.closeStationArInspect)
  const dismissOffsetWellInspect = useTrajectoryStore((s) => s.dismissOffsetWellInspect)
  const closeSurfaceMapPeephole = useTrajectoryStore((s) => s.closeSurfaceMapPeephole)
  const clearStationC2cPopover = useTrajectoryStore((s) => s.clearStationC2cPopover)
  const focusNext = useTrajectoryStore((s) => s.focusNextStation)
  const focusPrev = useTrajectoryStore((s) => s.focusPrevStation)
  const focusFirst = useTrajectoryStore((s) => s.focusFirstStation)
  const focusLast = useTrajectoryStore((s) => s.focusLastStation)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return
      if (e.key === 'Escape') {
        e.preventDefault()
        closeStationArInspect()
        const st = useTrajectoryStore.getState()
        if (st.stationC2cPopover) clearStationC2cPopover()
        else if (st.offsetWellInspectLocked) dismissOffsetWellInspect()
        else if (st.surfacePeepholeMainOpen || st.surfacePeepholeOffsetOpen) closeSurfaceMapPeephole()
      } else if (e.key === 'ArrowDown') {
        e.preventDefault()
        focusNext()
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        focusPrev()
      } else if (e.key === 'Home') {
        e.preventDefault()
        focusFirst()
      } else if (e.key === 'End') {
        e.preventDefault()
        focusLast()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [
    focusNext,
    focusPrev,
    focusFirst,
    focusLast,
    closeStationArInspect,
    dismissOffsetWellInspect,
    closeSurfaceMapPeephole,
    clearStationC2cPopover,
  ])

  useLayoutEffect(() => {
    const ctrl = ref.current
    if (ctrl) ctrl.smoothTime = stationArInspectOpen ? 0.82 : 0.42
  }, [stationArInspectOpen])

  useEffect(() => {
    const tr = cameraFollowWell === 'offset' ? offsetT : mainT
    if (!tr || tr.points.length === 0) return
    const i = THREE.MathUtils.clamp(idx, 0, tr.points.length - 1)
    const p = tr.points[i]
    const t = tr.tangents[i]
    const P = new THREE.Vector3(p.x, p.y, p.z)
    const T = new THREE.Vector3(t.x, t.y, t.z)
    const md = tr.cumulativeMd[i] ?? 0
    const depth = Math.max(0, -P.y)
    const surfaceProximate = i === 0 || md < 220 || depth < 95

    let eye: THREE.Vector3
    let target: THREE.Vector3
    if (stationArInspectOpen && cameraFollowWell === 'main') {
      const ft = framingInspectStation(P, T)
      eye = ft.eye
      target = ft.target
    } else if (cameraFollowWell === 'offset' && (offsetGlassPortalActive || offsetWellInspectLocked)) {
      const ft = framingOffsetWellLookdown(P, T)
      eye = ft.eye
      target = ft.target
    } else {
      const ft = framingForStation(P, T, { surfaceProximate })
      eye = ft.eye
      target = ft.target
    }

    if (Math.abs(gestureDrillOrbitYaw) > 1e-5 || Math.abs(gestureDrillOrbitPitch) > 1e-5) {
      const worldUp = new THREE.Vector3(0, 1, 0)
      const offset = eye.clone().sub(target)
      offset.applyAxisAngle(worldUp, gestureDrillOrbitYaw)
      const pitchAxis = new THREE.Vector3().crossVectors(offset, worldUp)
      if (pitchAxis.lengthSq() > 1e-14) {
        pitchAxis.normalize()
        offset.applyAxisAngle(pitchAxis, gestureDrillOrbitPitch)
      }
      eye.copy(target).add(offset)
    }

    const ctrl = ref.current
    if (!ctrl) return
    void ctrl.setLookAt(eye.x, eye.y, eye.z, target.x, target.y, target.z, true)
  }, [
    mainT,
    offsetT,
    cameraFollowWell,
    offsetGlassPortalActive,
    offsetWellInspectLocked,
    idx,
    stationArInspectOpen,
    gestureDrillOrbitYaw,
    gestureDrillOrbitPitch,
  ])

  return (
    <CameraControls
      ref={ref}
      makeDefault
      minDistance={2.5}
      maxDistance={48000}
      maxPolarAngle={Math.PI / 2 - 0.04}
      truckSpeed={0.55}
      dollySpeed={0.62}
    />
  )
}
