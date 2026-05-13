import { useCallback, useEffect, useRef, useState } from 'react'
import { useTrajectoryStore } from '../../state/trajectoryStore'
import { HandGestureInterpreter, type Lm } from '../../gesture/interpretHandGestures'
import { buildHandWireframePathD, handLmToOverlayPx } from '../../gesture/handWireframeWebcam'
import { probeWebXrCapabilities, type WebXrCaps } from '../../gesture/webXrProbe'
import { applyHandPilotEvents } from '../../gesture/applyHandPilotEvents'
import {
  WebcamDoublePinchClick,
  dispatchEscapeKey,
  dispatchSyntheticPointerMove,
  indexTipToViewportClient,
  isIndexPointingPose,
} from '../../gesture/webcamAirPointer'

const WASM_BASE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm'
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'

const PREVIEW_HIDDEN_KEY = 'handPilotHidePreview'

function readPreviewHiddenPref(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(PREVIEW_HIDDEN_KEY) === '1'
  } catch {
    return false
  }
}

/**
 * Experimental hand pilot: **webcam** (MediaPipe) and **immersive VR/AR** (WebXR + optional hand-tracking).
 * Both paths call the same store actions via `applyHandPilotEvents`.
 */
export function HandGesturePilot() {
  const [open, setOpen] = useState(false)
  const [running, setRunning] = useState(false)
  const [status, setStatus] = useState<string>('Off')
  const [xrCaps, setXrCaps] = useState<WebXrCaps | null>(null)
  const [previewHidden, setPreviewHidden] = useState(readPreviewHiddenPref)

  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const landmarkerRef = useRef<import('@mediapipe/tasks-vision').HandLandmarker | null>(null)
  const interpRef = useRef(new HandGestureInterpreter())
  const rafRef = useRef<number>(0)
  const handWireSvgRef = useRef<SVGSVGElement | null>(null)
  const handWireDomRef = useRef<{
    path0: SVGPathElement
    circles0: SVGCircleElement[]
    path1: SVGPathElement
    circles1: SVGCircleElement[]
  } | null>(null)
  const fingerCursorRef = useRef<HTMLDivElement | null>(null)
  const doublePinchRef = useRef(new WebcamDoublePinchClick())
  const lastAirClientRef = useRef<{ clientX: number; clientY: number } | null>(null)

  const requestXrHandSession = useTrajectoryStore((s) => s.requestXrHandSession)
  const requestXrHandSessionEnd = useTrajectoryStore((s) => s.requestXrHandSessionEnd)
  const xrHandSessionActive = useTrajectoryStore((s) => s.xrHandSessionActive)
  const xrHandSessionLastError = useTrajectoryStore((s) => s.xrHandSessionLastError)

  useEffect(() => {
    void probeWebXrCapabilities().then(setXrCaps)
  }, [])

  const stopCamera = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current)
    rafRef.current = 0
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    landmarkerRef.current?.close?.()
    landmarkerRef.current = null
    handWireDomRef.current = null
    const svg = handWireSvgRef.current
    if (svg) while (svg.firstChild) svg.removeChild(svg.firstChild)
    interpRef.current.reset()
    doublePinchRef.current.reset()
    lastAirClientRef.current = null
    const cur = fingerCursorRef.current
    if (cur) {
      cur.style.opacity = '0'
    }
    setRunning(false)
    setStatus('Off')
  }, [])

  useEffect(() => {
    if (!open) stopCamera()
  }, [open, stopCamera])

  const startCamera = useCallback(async () => {
    const video = videoRef.current
    if (!video) return
    setStatus('Starting camera…')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 1280, min: 640 },
          height: { ideal: 720, min: 480 },
          frameRate: { ideal: 60, max: 60 },
        },
        audio: false,
      })
      streamRef.current = stream
      video.srcObject = stream
      await video.play()
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Camera blocked')
      return
    }

    setStatus('Loading hand model…')
    try {
      const { FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision')
      const fileset = await FilesetResolver.forVisionTasks(WASM_BASE)
      const baseOpts = { modelAssetPath: MODEL_URL } as const
      let landmarker: import('@mediapipe/tasks-vision').HandLandmarker
      try {
        landmarker = await HandLandmarker.createFromOptions(fileset, {
          baseOptions: { ...baseOpts, delegate: 'GPU' },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.54,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        })
      } catch {
        landmarker = await HandLandmarker.createFromOptions(fileset, {
          baseOptions: { ...baseOpts, delegate: 'CPU' },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.54,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        })
      }
      landmarkerRef.current = landmarker
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'MediaPipe init failed')
      stopCamera()
      return
    }

    setRunning(true)
    setStatus('Live — one or both hands')
    doublePinchRef.current.reset()

    const ensureWireframeDom = (svg: SVGSVGElement) => {
      let h = handWireDomRef.current
      if (h && svg.contains(h.path0)) return h
      while (svg.firstChild) svg.removeChild(svg.firstChild)
      const mkHand = (pathClass: string) => {
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
        path.setAttribute('class', pathClass)
        const g = document.createElementNS('http://www.w3.org/2000/svg', 'g')
        const circles: SVGCircleElement[] = []
        for (let i = 0; i < 21; i++) {
          const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle')
          c.setAttribute('class', 'hand-gesture-pilot__hand-joint')
          c.setAttribute('r', '2.2')
          g.appendChild(c)
          circles.push(c)
        }
        svg.appendChild(path)
        svg.appendChild(g)
        return { path, circles }
      }
      const a = mkHand('hand-gesture-pilot__hand-path')
      const b = mkHand('hand-gesture-pilot__hand-path hand-gesture-pilot__hand-path--secondary')
      h = { path0: a.path, circles0: a.circles, path1: b.path, circles1: b.circles }
      handWireDomRef.current = h
      return h
    }

    const pinchDistLm = (lm: Lm[] | undefined) =>
      lm && lm.length > 8 ? Math.hypot(lm[4]!.x - lm[8]!.x, lm[4]!.y - lm[8]!.y) : 1

    const tick = () => {
      const lm = landmarkerRef.current
      const v = videoRef.current
      if (!lm || !v || v.readyState < 2) {
        rafRef.current = requestAnimationFrame(tick)
        return
      }
      const now = performance.now()
      const res = lm.detectForVideo(v, now)
      const raw = res.landmarks as Lm[][] | undefined
      const hands = raw?.filter((h) => h && h.length >= 21) ?? []
      const events = interpRef.current.interpretHands(hands, now, { mirrorVideoX: true })
      if (events.length) applyHandPilotEvents(events)

      const d0 = pinchDistLm(hands[0])
      const d1 = pinchDistLm(hands[1])
      const pinchMerged = hands.length >= 2 ? Math.min(d0, d1) : d0
      if (doublePinchRef.current.feed(pinchMerged, now)) {
        dispatchEscapeKey()
      }

      const curEl = fingerCursorRef.current
      let pointing: Lm[] | undefined
      for (const h of hands) {
        if (isIndexPointingPose(h)) {
          pointing = h
          break
        }
      }
      if (pointing && pointing.length > 8) {
        lastAirClientRef.current = indexTipToViewportClient(pointing, true)
        const pt = lastAirClientRef.current
        dispatchSyntheticPointerMove(pt.clientX, pt.clientY)
        if (curEl) {
          curEl.style.opacity = '1'
          curEl.style.left = `${pt.clientX}px`
          curEl.style.top = `${pt.clientY}px`
        }
      } else if (curEl) {
        curEl.style.opacity = '0'
      }

      const svg = handWireSvgRef.current
      if (svg && v.clientWidth > 0 && v.clientHeight > 0) {
        svg.setAttribute('viewBox', `0 0 ${v.clientWidth} ${v.clientHeight}`)
        const dom = ensureWireframeDom(svg)
        const jr = Math.max(1.65, Math.min(3.1, v.clientWidth * 0.014))
        const drawOne = (lm: Lm[] | undefined, path: SVGPathElement, circles: SVGCircleElement[]) => {
          if (lm && lm.length >= 21) {
            path.setAttribute('d', buildHandWireframePathD(lm, v))
            for (let i = 0; i < 21; i++) {
              const p = lm[i]!
              const { x, y } = handLmToOverlayPx(p.x, p.y, v)
              const c = circles[i]!
              c.setAttribute('cx', x.toFixed(2))
              c.setAttribute('cy', y.toFixed(2))
              c.setAttribute('r', String(jr))
              c.setAttribute('opacity', '1')
            }
          } else {
            path.setAttribute('d', '')
            for (const c of circles) c.setAttribute('opacity', '0')
          }
        }
        drawOne(hands[0], dom.path0, dom.circles0)
        drawOne(hands[1], dom.path1, dom.circles1)
      }

      rafRef.current = requestAnimationFrame(tick)
    }
    rafRef.current = requestAnimationFrame(tick)
  }, [stopCamera])

  useEffect(() => () => stopCamera(), [stopCamera])

  return (
    <div className={`hand-gesture-pilot ${open ? 'is-open' : ''}`}>
      <button
        type="button"
        className="hand-gesture-pilot__tab"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        title="Experimental webcam / XR hand pilot"
      >
        Hand pilot
      </button>
      {running && (
        <div
          ref={fingerCursorRef}
          className="hand-gesture-pilot__finger-cursor"
          aria-hidden
        />
      )}
      {open && (
        <div className="hand-gesture-pilot__panel" role="region" aria-label="Hand gesture pilot">
          <div
            className={`hand-gesture-pilot__preview-stack${previewHidden ? ' hand-gesture-pilot__preview-stack--hidden' : ''}`}
            aria-hidden={previewHidden}
          >
            <p className="hand-gesture-pilot__lead">
              <strong>Webcam:</strong> open this panel → <strong>Start webcam</strong> (browser will ask for camera
              permission). Uses MediaPipe on each video frame (up to <strong>two hands</strong>). Works on{' '}
              <code>https://</code> or <code>localhost</code> (secure context). Model/WASM load from Google + jsDelivr
              CDNs — allow network access. Gestures are tuned for <strong>natural</strong> motion (no need to exaggerate
              slowly). Use <strong>Hide preview</strong> to collapse this block while keeping tracking live.
            </p>
            <p className="hand-gesture-pilot__lead">
              <strong>VR / AR:</strong> uses <code>navigator.xr.requestSession</code> with{' '}
              <code>{`optionalFeatures: ['hand-tracking', …]`}</code>. The Three.js canvas calls{' '}
              <code>gl.xr.setSession(session)</code> so the scene renders to the headset. Hand joints are read each XR
              frame and mapped to the same gestures as the webcam path.
            </p>
            <ul className="hand-gesture-pilot__hints">
              <li>
                <strong>Open palm → closed fist</strong> → next station · <strong>Closed fist → open palm</strong> →
                previous station
              </li>
              <li>
                <strong>Open palm → pinch</strong> (thumb–index, not a full fist) → exit AR inspect / zoom out ·{' '}
                <strong>Hold pinch then release open</strong> → zoom in / open AR inspect at current station (still
                hand fairly still; quick flicks won’t trigger zoom)
              </li>
              <li>
                <strong>Point index finger</strong> → cursor follows tip; synthetic <code>pointermove</code> /{' '}
                <code>mousemove</code> under the tip (mirror-corrected to viewport)
              </li>
              <li>
                <strong>Double quick pinch</strong> (tap–tap on either hand) → <code>Escape</code> (close dialogs / many
                panels)
              </li>
            <li>
              <strong>Open palm roll</strong> (one hand, palm plane turning left/right) → orbit yaw around vertical
            </li>
            <li>
              <strong>Two-hand look up/down</strong>: hold a clear <strong>open palm</strong> on one hand (anchor),
              tilt the <strong>other</strong> hand (wrist↔middle finger toward ceiling or floor in the preview) →
              camera pitch
            </li>
            </ul>
            <div className="hand-gesture-pilot__xr">
              {xrCaps ? (
                <>
                  WebXR immersive-vr: {xrCaps.immersiveVr ? 'yes' : 'no'} · immersive-ar:{' '}
                  {xrCaps.immersiveAr ? 'yes' : 'no'}
                </>
              ) : (
                'Probing WebXR…'
              )}
            </div>
            {xrHandSessionLastError && (
              <p className="hand-gesture-pilot__err" role="alert">
                {xrHandSessionLastError}
              </p>
            )}
            <div className="hand-gesture-pilot__xr-row">
              <button
                type="button"
                className="hand-gesture-pilot__btn"
                disabled={!xrCaps?.immersiveVr || xrHandSessionActive}
                onClick={() => requestXrHandSession('immersive-vr')}
              >
                Enter VR (hands)
              </button>
              <button
                type="button"
                className="hand-gesture-pilot__btn"
                disabled={!xrCaps?.immersiveAr || xrHandSessionActive}
                onClick={() => requestXrHandSession('immersive-ar')}
              >
                Enter AR (hands)
              </button>
              <button
                type="button"
                className="hand-gesture-pilot__btn"
                disabled={!xrHandSessionActive}
                onClick={() => requestXrHandSessionEnd()}
              >
                End XR session
              </button>
            </div>
            {xrHandSessionActive && (
              <p className="hand-gesture-pilot__xr-active">XR session active — exit from the headset or use End above.</p>
            )}
            <div
              className={`hand-gesture-pilot__video-wrap${previewHidden ? ' hand-gesture-pilot__video-wrap--hidden' : ''}`}
            >
              <video ref={videoRef} className="hand-gesture-pilot__video" playsInline muted autoPlay />
              <svg
                ref={handWireSvgRef}
                className="hand-gesture-pilot__hand-wire"
                preserveAspectRatio="none"
                aria-hidden
              />
            </div>
            <p className="hand-gesture-pilot__mirror-note">
              Preview is mirrored (CSS); palm orbit uses <strong>mirror-corrected</strong> motion for webcam.
            </p>
          </div>
          <div className="hand-gesture-pilot__row">
            {!running ? (
              <button type="button" className="hand-gesture-pilot__btn" onClick={() => void startCamera()}>
                Start webcam
              </button>
            ) : (
              <button type="button" className="hand-gesture-pilot__btn" onClick={stopCamera}>
                Stop webcam
              </button>
            )}
            {running && (
              <button
                type="button"
                className="hand-gesture-pilot__btn"
                onClick={() => {
                  setPreviewHidden((h) => {
                    const next = !h
                    try {
                      localStorage.setItem(PREVIEW_HIDDEN_KEY, next ? '1' : '0')
                    } catch {
                      /* ignore */
                    }
                    return next
                  })
                }}
              >
                {previewHidden ? 'Show preview' : 'Hide preview'}
              </button>
            )}
            <span className="hand-gesture-pilot__status">{status}</span>
          </div>
        </div>
      )}
    </div>
  )
}
