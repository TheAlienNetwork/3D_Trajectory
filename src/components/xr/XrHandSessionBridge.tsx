import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import { useTrajectoryStore } from '../../state/trajectoryStore'
import { XrHandGestureInterpreter } from '../../gesture/interpretXrHands'
import { applyHandPilotEvents } from '../../gesture/applyHandPilotEvents'

const xrSessionStartLocks = new Set<number>()

/**
 * Lives inside `<Canvas>` so it can call `gl.xr.setSession` for immersive VR/AR with optional
 * `hand-tracking`, then map XRHand joint poses to the same `HandPilotEvent`s as the webcam pilot.
 */
export function XrHandSessionBridge() {
  const gl = useThree((s) => s.gl)
  const xrReq = useTrajectoryStore((s) => s.xrSessionRequest)
  const endReq = useTrajectoryStore((s) => s.xrSessionEndRequested)

  const sessionRef = useRef<XRSession | null>(null)
  const refSpaceRef = useRef<XRReferenceSpace | null>(null)
  const interpRef = useRef(new XrHandGestureInterpreter())
  const startingRef = useRef(false)

  useEffect(() => {
    if (!endReq) return
    useTrajectoryStore.setState({ xrSessionEndRequested: false })
    const s = sessionRef.current
    if (s) {
      try {
        s.end()
      } catch {
        /**/
      }
    }
  }, [endReq])

  useEffect(() => {
    if (!xrReq) return

    if (startingRef.current || sessionRef.current) {
      useTrajectoryStore.setState({
        xrSessionRequest: null,
        xrHandSessionLastError:
          'Already in an XR session. Exit from the headset (or use “End XR session”) before starting another.',
      })
      return
    }

    const nonce = xrReq.nonce
    if (xrSessionStartLocks.has(nonce)) return
    xrSessionStartLocks.add(nonce)

    const xr = navigator.xr
    if (!xr) {
      useTrajectoryStore.setState({
        xrSessionRequest: null,
        xrHandSessionLastError: 'WebXR is not available in this browser.',
      })
      return
    }

    const { mode } = xrReq
    useTrajectoryStore.setState({ xrSessionRequest: null })
    startingRef.current = true

    void (async () => {
      try {
        const ok = await xr.isSessionSupported(mode)
        if (!ok) {
          useTrajectoryStore.setState({
            xrHandSessionLastError: `${mode} is not supported on this device or browser.`,
          })
          startingRef.current = false
          return
        }

        const session = await xr.requestSession(mode, {
          optionalFeatures: ['hand-tracking', 'local-floor', 'bounded-floor'],
        })

        let refSpace: XRReferenceSpace
        try {
          refSpace = await session.requestReferenceSpace('local-floor')
        } catch {
          refSpace = await session.requestReferenceSpace('viewer')
        }

        sessionRef.current = session
        refSpaceRef.current = refSpace

        await gl.xr.setSession(session)

        useTrajectoryStore.getState().setXrHandSessionActive(true)
        useTrajectoryStore.getState().setXrHandSessionLastError(null)
        interpRef.current.reset()

        session.addEventListener('end', () => {
          sessionRef.current = null
          refSpaceRef.current = null
          interpRef.current.reset()
          void gl.xr.setSession(null)
          useTrajectoryStore.getState().setXrHandSessionActive(false)
          startingRef.current = false
        })

        startingRef.current = false
      } catch (e) {
        useTrajectoryStore.setState({
          xrHandSessionLastError: e instanceof Error ? e.message : String(e),
        })
        startingRef.current = false
      }
    })()
  }, [xrReq?.nonce, xrReq?.mode, gl])

  useFrame((_state, _delta, xrFrame) => {
    if (!xrFrame) return
    const session = sessionRef.current
    const refSpace = refSpaceRef.current
    if (!session || !refSpace) return

    const now = performance.now()
    const handedSources = [...session.inputSources].filter((s) => s.hand)
    for (let i = 0; i < Math.min(2, handedSources.length); i++) {
      const events = interpRef.current.interpretFrame(xrFrame, refSpace, handedSources[i]!, now, i as 0 | 1)
      if (events.length) applyHandPilotEvents(events)
    }
    if (handedSources.length >= 2) {
      const pe = interpRef.current.emitPairHandPitchDelta(
        xrFrame,
        refSpace,
        handedSources[0]!,
        handedSources[1]!,
        now,
      )
      if (pe.length) applyHandPilotEvents(pe)
    } else {
      interpRef.current.resetPairPitchEma()
    }
  })

  return null
}
